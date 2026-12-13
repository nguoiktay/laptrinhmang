using System.Security.Claims;
using ChatApp.Data;
using ChatApp.Hubs;
using ChatApp.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Controllers;

[ApiController, Authorize, Route("api/conversations")]
public class ConversationsController(AppDbContext db, ChatService chat, IHubContext<ChatHub> hub) : ControllerBase
{
    private string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;
    private string DisplayName => User.Identity!.Name!;

    [HttpGet]
    public Task<List<ConversationDto>> GetAll()
    {
        var userId = UserId;

        return db.Members
            .Where(m => m.UserId == userId)
            .Select(m => new ConversationDto(
                m.ConversationId,
                m.Conversation.Type,
                m.Conversation.Name,
                m.Conversation.Members
                    .OrderBy(x => x.JoinedAt)
                    .Select(x => new MemberDto(x.UserId, x.User.DisplayName, x.Role, x.LastReadMessageId, x.User.AvatarUrl))
                    .ToList(),
                m.Conversation.Messages.AsQueryable()
                    .OrderByDescending(x => x.Id)
                    .Select(MessageDto.FromMessage)
                    .FirstOrDefault(),
                m.Conversation.Messages.Count(x => x.Id > m.LastReadMessageId && x.SenderId != userId),
                m.IsMuted,
                m.Conversation.Theme))
            .ToListAsync();
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateConversationRequest request)
    {
        var userId = UserId;
        var memberIds = request.MemberIds.Append(userId).Distinct().ToList();

        if (await db.Users.CountAsync(u => memberIds.Contains(u.Id)) != memberIds.Count)
            return BadRequest(new { error = "Có người dùng không tồn tại" });

        if (request.Type == ConversationType.Direct)
        {
            if (memberIds.Count != 2)
                return BadRequest(new { error = "Chat 1-1 cần đúng 2 người" });

            var existingId = await db.Conversations
                .Where(c => c.Type == ConversationType.Direct && c.Members.All(m => memberIds.Contains(m.UserId)))
                .Select(c => (int?)c.Id)
                .FirstOrDefaultAsync();
            if (existingId != null) return Ok(new { id = existingId });
        }
        else if (string.IsNullOrWhiteSpace(request.Name))
        {
            return BadRequest(new { error = "Nhóm cần có tên" });
        }

        var isGroup = request.Type == ConversationType.Group;
        var conversation = new Conversation
        {
            Type = request.Type,
            Name = isGroup ? request.Name!.Trim() : null,
            Members = memberIds.Select(id => new ConversationMember
            {
                UserId = id,
                Role = isGroup && id == userId ? MemberRole.Owner : MemberRole.Member
            }).ToList()
        };
        db.Conversations.Add(conversation);
        await db.SaveChangesAsync();

        foreach (var id in memberIds)
            await chat.AddToGroupAsync(id, conversation.Id);

        await hub.Clients.Group(ChatService.GroupName(conversation.Id)).SendAsync("ConversationCreated", conversation.Id);
        if (isGroup)
            await chat.SendSystemMessageAsync(conversation.Id, userId, $"{DisplayName} đã tạo nhóm");

        return Ok(new { id = conversation.Id });
    }

    [HttpPatch("{id}")]
    public async Task<IActionResult> Rename(int id, RenameConversationRequest request)
    {
        var name = (request.Name ?? "").Trim();
        if (name.Length == 0 || name.Length > 100)
            return BadRequest(new { error = "Tên nhóm phải từ 1 đến 100 ký tự" });

        var conversation = await db.Conversations
            .Include(c => c.Members)
            .FirstOrDefaultAsync(c => c.Id == id && c.Type == ConversationType.Group);
        if (conversation == null) return NotFound();

        var isOwner = conversation.Members.Any(m => m.UserId == UserId && m.Role == MemberRole.Owner);
        if (!isOwner) return Forbid();

        conversation.Name = name;
        await db.SaveChangesAsync();

        await chat.SendSystemMessageAsync(id, UserId, $"{DisplayName} đã đổi tên nhóm thành \"{name}\"");
        await hub.Clients.Group(ChatService.GroupName(id)).SendAsync("ConversationUpdated", id);
        return NoContent();
    }

    [HttpPut("{id}/mute")]
    public async Task<IActionResult> SetMute(int id, MuteConversationRequest request)
    {
        var member = await db.Members.FindAsync(id, UserId);
        if (member == null) return NotFound();

        member.IsMuted = request.IsMuted;
        await db.SaveChangesAsync();
        return Ok(new { isMuted = member.IsMuted });
    }

    [HttpPut("{id}/theme")]
    public async Task<IActionResult> SetTheme(int id, ThemeConversationRequest request)
    {
        if (!await chat.IsMemberAsync(id, UserId)) return Forbid();

        var theme = string.IsNullOrWhiteSpace(request.Theme) ? null : request.Theme.Trim();
        var valid = theme == null || (theme.Length <= 300 && (theme.StartsWith("/uploads/") || theme.All(c => char.IsLetterOrDigit(c) || c == '-')));
        if (!valid) return BadRequest(new { error = "Chủ đề không hợp lệ" });

        var conversation = await db.Conversations.FindAsync(id);
        if (conversation == null) return NotFound();

        conversation.Theme = theme;
        await db.SaveChangesAsync();

        await chat.SendSystemMessageAsync(id, UserId, $"{DisplayName} đã đổi ảnh nền cuộc trò chuyện");
        await hub.Clients.Group(ChatService.GroupName(id)).SendAsync("ConversationUpdated", id);
        return Ok(new { theme });
    }

    [HttpPost("{id}/members")]
    public async Task<IActionResult> AddMember(int id, AddMemberRequest request)
    {
        var userId = UserId;
        var isOwner = await db.Members.AnyAsync(m => m.ConversationId == id && m.UserId == userId && m.Role == MemberRole.Owner);
        if (!isOwner) return Forbid();

        var newUser = await db.Users.FindAsync(request.UserId);
        if (newUser == null) return NotFound();
        if (await chat.IsMemberAsync(id, newUser.Id))
            return BadRequest(new { error = "Người này đã ở trong nhóm" });

        var lastMessageId = await db.Messages.Where(m => m.ConversationId == id).MaxAsync(m => (long?)m.Id) ?? 0;
        db.Members.Add(new ConversationMember { ConversationId = id, UserId = newUser.Id, LastReadMessageId = lastMessageId });
        await db.SaveChangesAsync();

        await chat.AddToGroupAsync(newUser.Id, id);
        await chat.SendSystemMessageAsync(id, userId, $"{DisplayName} đã thêm {newUser.DisplayName} vào nhóm");
        await hub.Clients.Group(ChatService.GroupName(id)).SendAsync("MemberAdded", id, newUser.Id);

        return NoContent();
    }

    [HttpDelete("{id}/members/{memberId}")]
    public async Task<IActionResult> RemoveMember(int id, string memberId)
    {
        var conversation = await db.Conversations
            .Include(c => c.Members).ThenInclude(m => m.User)
            .FirstOrDefaultAsync(c => c.Id == id && c.Type == ConversationType.Group);

        var me = conversation?.Members.FirstOrDefault(m => m.UserId == UserId);
        var target = conversation?.Members.FirstOrDefault(m => m.UserId == memberId);
        if (conversation == null || me == null || target == null) return NotFound();
        if (me != target && me.Role != MemberRole.Owner) return Forbid();

        conversation.Members.Remove(target);
        if (conversation.Members.Count == 0)
            db.Conversations.Remove(conversation);
        else if (target.Role == MemberRole.Owner)
            conversation.Members.OrderBy(m => m.JoinedAt).First().Role = MemberRole.Owner;
        await db.SaveChangesAsync();

        if (conversation.Members.Count > 0)
        {
            var text = me == target
                ? $"{target.User.DisplayName} đã rời nhóm"
                : $"{me.User.DisplayName} đã xóa {target.User.DisplayName} khỏi nhóm";
            await chat.SendSystemMessageAsync(id, me.UserId, text);
        }

        await hub.Clients.Group(ChatService.GroupName(id)).SendAsync("MemberRemoved", id, memberId);
        await chat.RemoveFromGroupAsync(memberId, id);

        return NoContent();
    }

    [HttpGet("{id}/messages")]
    public async Task<IActionResult> GetMessages(int id, long? beforeId, int limit = 30)
    {
        if (!await chat.IsMemberAsync(id, UserId)) return Forbid();

        var messages = await db.Messages
            .Where(m => m.ConversationId == id && (beforeId == null || m.Id < beforeId))
            .OrderByDescending(m => m.Id)
            .Take(Math.Clamp(limit, 1, 100))
            .Select(MessageDto.FromMessage)
            .ToListAsync();

        messages.Reverse();
        return Ok(messages);
    }

    [HttpGet("{id}/search")]
    public async Task<IActionResult> SearchMessages(int id, string? q)
    {
        if (!await chat.IsMemberAsync(id, UserId)) return Forbid();

        var term = q?.Trim() ?? "";
        if (term.Length == 0) return Ok(new List<MessageDto>());

        var messages = await db.Messages
            .Where(m => m.ConversationId == id && !m.IsDeleted && m.Type != MessageType.System &&
                (m.Content.Contains(term) || (m.AttachmentName != null && m.AttachmentName.Contains(term))))
            .OrderByDescending(m => m.Id)
            .Take(30)
            .Select(MessageDto.FromMessage)
            .ToListAsync();

        return Ok(messages);
    }

    [HttpGet("{id}/sync")]
    public async Task<IActionResult> Sync(int id, long afterId)
    {
        if (!await chat.IsMemberAsync(id, UserId)) return Forbid();

        var messages = await db.Messages
            .Where(m => m.ConversationId == id && m.Id > afterId)
            .OrderBy(m => m.Id)
            .Select(MessageDto.FromMessage)
            .ToListAsync();

        return Ok(messages);
    }
}
