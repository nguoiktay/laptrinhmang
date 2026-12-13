using ChatApp.Data;
using ChatApp.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Hubs;

[Authorize]
public class ChatHub(AppDbContext db, ChatService chat, PresenceTracker presence) : Hub
{
    private string UserId => Context.UserIdentifier!;

    public override async Task OnConnectedAsync()
    {
        var conversationIds = await db.Members.Where(m => m.UserId == UserId).Select(m => m.ConversationId).ToListAsync();
        foreach (var id in conversationIds)
            await Groups.AddToGroupAsync(Context.ConnectionId, ChatService.GroupName(id));

        if (presence.Add(UserId, Context.ConnectionId))
            await Clients.Others.SendAsync("PresenceChanged", UserId, true);

        await Clients.Caller.SendAsync("OnlineUsers", presence.GetOnlineUsers());
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (presence.Remove(UserId, Context.ConnectionId))
            await Clients.Others.SendAsync("PresenceChanged", UserId, false);
    }

    public async Task<MessageDto> SendMessage(
        int conversationId,
        string content,
        string clientMessageId,
        MessageType type,
        string? attachmentUrl,
        string? attachmentName)
    {
        content = (content ?? "").Trim();
        if (type == MessageType.System)
            throw new HubException("Loại tin nhắn không hợp lệ");
        if (type == MessageType.Text && content.Length == 0)
            throw new HubException("Tin nhắn không được để trống");
        if (content.Length > 2000)
            throw new HubException("Tin nhắn tối đa 2000 ký tự");
        if (type is MessageType.Image or MessageType.File)
        {
            if (string.IsNullOrWhiteSpace(attachmentUrl) || !attachmentUrl.StartsWith("/uploads/"))
                throw new HubException("Tệp đính kèm không hợp lệ");
        }
        else
        {
            attachmentUrl = null;
            attachmentName = null;
        }
        if (clientMessageId.Length == 0 || clientMessageId.Length > 50)
            throw new HubException("clientMessageId không hợp lệ");
        if (!await chat.IsMemberAsync(conversationId, UserId))
            throw new HubException("Bạn không ở trong hội thoại này");

        return await chat.SendMessageAsync(conversationId, UserId, content, type, clientMessageId, attachmentUrl, attachmentName);
    }

    public async Task<MessageDto> EditMessage(long messageId, string content)
    {
        content = (content ?? "").Trim();
        if (content.Length > 2000)
            throw new HubException("Tin nhắn tối đa 2000 ký tự");

        var message = await db.Messages.FindAsync(messageId);
        if (message == null || message.SenderId != UserId || message.IsDeleted || message.Type == MessageType.System)
            throw new HubException("Không thể sửa tin nhắn này");
        if (message.Type == MessageType.Text && content.Length == 0)
            throw new HubException("Tin nhắn không được để trống");

        message.Content = content;
        message.EditedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();

        var dto = await db.Messages.Where(m => m.Id == messageId).Select(MessageDto.FromMessage).FirstAsync();
        await Clients.Group(ChatService.GroupName(message.ConversationId)).SendAsync("MessageUpdated", dto);
        return dto;
    }

    public async Task DeleteMessage(long messageId)
    {
        var message = await db.Messages.FindAsync(messageId);
        if (message == null || message.SenderId != UserId || message.Type == MessageType.System)
            throw new HubException("Không thể thu hồi tin nhắn này");
        if (message.IsDeleted) return;

        message.IsDeleted = true;
        message.Content = "";
        message.AttachmentUrl = null;
        message.AttachmentName = null;
        await db.Reactions.Where(r => r.MessageId == messageId).ExecuteDeleteAsync();
        await db.SaveChangesAsync();

        var dto = await db.Messages.Where(m => m.Id == messageId).Select(MessageDto.FromMessage).FirstAsync();
        await Clients.Group(ChatService.GroupName(message.ConversationId)).SendAsync("MessageUpdated", dto);
    }

    public async Task ToggleReaction(long messageId, string emoji)
    {
        emoji = (emoji ?? "").Trim();
        if (emoji.Length == 0 || emoji.Length > 16)
            throw new HubException("Biểu tượng không hợp lệ");

        var message = await db.Messages
            .Where(m => m.Id == messageId)
            .Select(m => new { m.ConversationId, m.IsDeleted, m.Type })
            .FirstOrDefaultAsync();
        if (message == null || message.IsDeleted || message.Type == MessageType.System)
            throw new HubException("Không thể thả cảm xúc tin nhắn này");
        if (!await chat.IsMemberAsync(message.ConversationId, UserId))
            throw new HubException("Bạn không ở trong hội thoại này");

        var existing = await db.Reactions.FindAsync(messageId, UserId, emoji);
        if (existing != null) db.Reactions.Remove(existing);
        else db.Reactions.Add(new MessageReaction { MessageId = messageId, UserId = UserId, Emoji = emoji });

        await db.SaveChangesAsync();

        var reactions = await db.Reactions
            .Where(r => r.MessageId == messageId)
            .Select(r => new ReactionDto(r.Emoji, r.UserId))
            .ToListAsync();

        await Clients.Group(ChatService.GroupName(message.ConversationId))
            .SendAsync("ReactionUpdated", message.ConversationId, messageId, reactions);
    }

    public Task StartTyping(int conversationId) => SendTypingAsync(conversationId, true);

    public Task StopTyping(int conversationId) => SendTypingAsync(conversationId, false);

    public async Task MarkAsRead(int conversationId, long messageId)
    {
        var member = await db.Members.FindAsync(conversationId, UserId);
        if (member == null || messageId <= member.LastReadMessageId) return;

        member.LastReadMessageId = messageId;
        await db.SaveChangesAsync();
        await Clients.Group(ChatService.GroupName(conversationId)).SendAsync("MessageRead", conversationId, UserId, messageId);
    }

    private async Task SendTypingAsync(int conversationId, bool isTyping)
    {
        if (!await chat.IsMemberAsync(conversationId, UserId)) return;
        await Clients.OthersInGroup(ChatService.GroupName(conversationId)).SendAsync("UserTyping", conversationId, UserId, isTyping);
    }
}
