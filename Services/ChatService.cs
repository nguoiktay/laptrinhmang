using ChatApp.Data;
using ChatApp.Hubs;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Services;

public class ChatService(AppDbContext db, IHubContext<ChatHub> hub, PresenceTracker presence, PushQueue pushQueue)
{
    public static string GroupName(int conversationId) => $"conv:{conversationId}";

    public Task<bool> IsMemberAsync(int conversationId, string userId) =>
        db.Members.AnyAsync(m => m.ConversationId == conversationId && m.UserId == userId);

    public async Task AddToGroupAsync(string userId, int conversationId)
    {
        foreach (var connectionId in presence.GetConnections(userId))
            await hub.Groups.AddToGroupAsync(connectionId, GroupName(conversationId));
    }

    public async Task RemoveFromGroupAsync(string userId, int conversationId)
    {
        foreach (var connectionId in presence.GetConnections(userId))
            await hub.Groups.RemoveFromGroupAsync(connectionId, GroupName(conversationId));
    }

    public Task<MessageDto> SendSystemMessageAsync(int conversationId, string senderId, string content) =>
        SendMessageAsync(conversationId, senderId, content, MessageType.System, Guid.NewGuid().ToString());

    public async Task<MessageDto> SendMessageAsync(
        int conversationId,
        string senderId,
        string content,
        MessageType type,
        string clientMessageId,
        string? attachmentUrl = null,
        string? attachmentName = null)
    {
        var existing = await db.Messages
            .Where(m => m.ConversationId == conversationId && m.SenderId == senderId && m.ClientMessageId == clientMessageId)
            .Select(MessageDto.FromMessage)
            .FirstOrDefaultAsync();
        if (existing != null) return existing;

        var message = new Message
        {
            ConversationId = conversationId,
            SenderId = senderId,
            Content = content,
            Type = type,
            ClientMessageId = clientMessageId,
            AttachmentUrl = attachmentUrl,
            AttachmentName = attachmentName
        };
        db.Messages.Add(message);
        await db.SaveChangesAsync();

        var dto = await db.Messages.Where(m => m.Id == message.Id).Select(MessageDto.FromMessage).FirstAsync();
        await hub.Clients.Group(GroupName(conversationId)).SendAsync("ReceiveMessage", dto);

        await QueuePushAsync(dto);
        return dto;
    }

    private async Task QueuePushAsync(MessageDto message)
    {
        var memberIds = await db.Members
            .Where(m => m.ConversationId == message.ConversationId && m.UserId != message.SenderId && !m.IsMuted)
            .Select(m => m.UserId)
            .ToListAsync();

        var offlineIds = memberIds.Where(id => !presence.IsOnline(id)).ToList();
        if (offlineIds.Count == 0) return;

        var conversation = await db.Conversations.FirstAsync(c => c.Id == message.ConversationId);
        var title = conversation.Type == ConversationType.Group ? $"{message.SenderName} ({conversation.Name})" : message.SenderName;
        var preview = message.Content;
        if (string.IsNullOrEmpty(preview))
            preview = message.Type == MessageType.Image ? "[Hình ảnh]" : $"[Tệp] {message.AttachmentName}";
        var body = preview.Length > 100 ? preview[..100] + "..." : preview;

        pushQueue.Add(new PushJob(offlineIds, title, body, message.ConversationId));
    }
}
