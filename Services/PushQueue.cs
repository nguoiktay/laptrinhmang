using System.Net;
using System.Text.Json;
using System.Threading.Channels;
using ChatApp.Data;
using Lib.Net.Http.WebPush.Authentication;
using Microsoft.EntityFrameworkCore;
using WebPush = Lib.Net.Http.WebPush;

namespace ChatApp.Services;

public record PushJob(List<string> UserIds, string Title, string Body, int ConversationId);

public class PushQueue
{
    private readonly Channel<PushJob> channel = Channel.CreateUnbounded<PushJob>();

    public void Add(PushJob job) => channel.Writer.TryWrite(job);

    public IAsyncEnumerable<PushJob> ReadAllAsync(CancellationToken ct) => channel.Reader.ReadAllAsync(ct);
}

public class PushWorker(PushQueue queue, IServiceScopeFactory scopeFactory, AppKeys keys, ILogger<PushWorker> logger) : BackgroundService
{
    private readonly WebPush.PushServiceClient client = new()
    {
        DefaultAuthentication = new VapidAuthentication(keys.VapidPublicKey, keys.VapidPrivateKey) { Subject = "mailto:admin@example.com" }
    };

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await foreach (var job in queue.ReadAllAsync(ct))
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            var subscriptions = await db.PushSubscriptions.Where(s => job.UserIds.Contains(s.UserId)).ToListAsync(ct);
            var payload = JsonSerializer.Serialize(new { title = job.Title, body = job.Body, conversationId = job.ConversationId });

            foreach (var subscription in subscriptions)
            {
                var target = new WebPush.PushSubscription { Endpoint = subscription.Endpoint };
                target.SetKey(WebPush.PushEncryptionKeyName.P256DH, subscription.P256dh);
                target.SetKey(WebPush.PushEncryptionKeyName.Auth, subscription.Auth);

                try
                {
                    await client.RequestPushMessageDeliveryAsync(target, new WebPush.PushMessage(payload), ct);
                }
                catch (WebPush.PushServiceClientException ex) when (ex.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
                {
                    db.PushSubscriptions.Remove(subscription);
                }
                catch (Exception ex)
                {
                    logger.LogWarning(ex, "Gửi push thất bại");
                }
            }

            await db.SaveChangesAsync(ct);
        }
    }
}
