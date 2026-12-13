using System.Linq.Expressions;
using ChatApp.Data;

namespace ChatApp;

public record RegisterRequest(string UserName, string? DisplayName, string Password);
public record LoginRequest(string UserName, string Password);
public record UserDto(string Id, string UserName, string DisplayName, string? AvatarUrl);
public record UpdateProfileRequest(string? DisplayName, string? AvatarUrl);
public record LoginResponse(string Token, UserDto User);

public record CreateConversationRequest(ConversationType Type, string? Name, List<string> MemberIds);
public record RenameConversationRequest(string Name);
public record MuteConversationRequest(bool IsMuted);
public record ThemeConversationRequest(string? Theme);
public record AddMemberRequest(string UserId);
public record MemberDto(string UserId, string DisplayName, MemberRole Role, long LastReadMessageId, string? AvatarUrl);
public record ConversationDto(int Id, ConversationType Type, string? Name, List<MemberDto> Members, MessageDto? LastMessage, int Unread, bool IsMuted, string? Theme);

public record PushSubscribeRequest(string Endpoint, string P256dh, string Auth);
public record PushUnsubscribeRequest(string Endpoint);

public record ReactionDto(string Emoji, string UserId);

public record MessageDto(
    long Id,
    int ConversationId,
    string SenderId,
    string SenderName,
    string Content,
    MessageType Type,
    string ClientMessageId,
    DateTimeOffset CreatedAt,
    string? AttachmentUrl,
    string? AttachmentName,
    DateTimeOffset? EditedAt,
    bool IsDeleted,
    List<ReactionDto> Reactions)
{
    public static readonly Expression<Func<Message, MessageDto>> FromMessage = m =>
        new MessageDto(
            m.Id,
            m.ConversationId,
            m.SenderId,
            m.Sender.DisplayName,
            m.IsDeleted ? "" : m.Content,
            m.Type,
            m.ClientMessageId,
            m.CreatedAt,
            m.IsDeleted ? null : m.AttachmentUrl,
            m.IsDeleted ? null : m.AttachmentName,
            m.EditedAt,
            m.IsDeleted,
            m.Reactions.Select(r => new ReactionDto(r.Emoji, r.UserId)).ToList());
}
