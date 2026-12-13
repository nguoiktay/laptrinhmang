using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Identity;

namespace ChatApp.Data;

[JsonConverter(typeof(JsonStringEnumConverter<ConversationType>))]
public enum ConversationType { Direct, Group }

[JsonConverter(typeof(JsonStringEnumConverter<MemberRole>))]
public enum MemberRole { Member, Owner }

[JsonConverter(typeof(JsonStringEnumConverter<MessageType>))]
public enum MessageType { Text, System, Image, File }

public class AppUser : IdentityUser
{
    public string DisplayName { get; set; } = "";
    public string? AvatarUrl { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public class Conversation
{
    public int Id { get; set; }
    public ConversationType Type { get; set; }
    public string? Name { get; set; }
    public string? Theme { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public List<ConversationMember> Members { get; set; } = [];
    public List<Message> Messages { get; set; } = [];
}

public class ConversationMember
{
    public int ConversationId { get; set; }
    public Conversation Conversation { get; set; } = null!;
    public string UserId { get; set; } = "";
    public AppUser User { get; set; } = null!;
    public MemberRole Role { get; set; }
    public DateTimeOffset JoinedAt { get; set; } = DateTimeOffset.UtcNow;
    public long LastReadMessageId { get; set; }
    public bool IsMuted { get; set; }
}

public class Message
{
    public long Id { get; set; }
    public int ConversationId { get; set; }
    public Conversation Conversation { get; set; } = null!;
    public string SenderId { get; set; } = "";
    public AppUser Sender { get; set; } = null!;
    public string Content { get; set; } = "";
    public MessageType Type { get; set; }
    [MaxLength(50)]
    public string ClientMessageId { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public string? AttachmentUrl { get; set; }
    public string? AttachmentName { get; set; }
    public DateTimeOffset? EditedAt { get; set; }
    public bool IsDeleted { get; set; }
    public List<MessageReaction> Reactions { get; set; } = [];
}

public class MessageReaction
{
    public long MessageId { get; set; }
    public Message Message { get; set; } = null!;
    [MaxLength(450)]
    public string UserId { get; set; } = "";
    [MaxLength(16)]
    public string Emoji { get; set; } = "";
}

public class PushSubscription
{
    public int Id { get; set; }
    public string UserId { get; set; } = "";
    [MaxLength(800)]
    public string Endpoint { get; set; } = "";
    public string P256dh { get; set; } = "";
    public string Auth { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
