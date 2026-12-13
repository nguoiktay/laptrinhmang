using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : IdentityUserContext<AppUser>(options)
{
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ConversationMember> Members => Set<ConversationMember>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<MessageReaction> Reactions => Set<MessageReaction>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<ConversationMember>().HasKey(m => new { m.ConversationId, m.UserId });
        builder.Entity<ConversationMember>().HasIndex(m => m.UserId);

        builder.Entity<Message>().HasIndex(m => new { m.ConversationId, m.Id });
        builder.Entity<Message>().HasIndex(m => new { m.ConversationId, m.ClientMessageId }).IsUnique();

        builder.Entity<MessageReaction>().HasKey(r => new { r.MessageId, r.UserId, r.Emoji });

        builder.Entity<PushSubscription>().HasIndex(s => s.Endpoint).IsUnique();
    }
}
