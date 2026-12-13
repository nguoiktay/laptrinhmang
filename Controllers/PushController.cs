using System.Security.Claims;
using ChatApp.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Controllers;

[ApiController, Authorize, Route("api/push")]
public class PushController(AppDbContext db, AppKeys keys) : ControllerBase
{
    [HttpGet("vapid-public-key")]
    public IActionResult GetVapidPublicKey() => Ok(new { publicKey = keys.VapidPublicKey });

    [HttpPost("subscribe")]
    public async Task<IActionResult> Subscribe(PushSubscribeRequest request)
    {
        var subscription = await db.PushSubscriptions.FirstOrDefaultAsync(s => s.Endpoint == request.Endpoint);
        if (subscription == null)
        {
            subscription = new PushSubscription { Endpoint = request.Endpoint };
            db.PushSubscriptions.Add(subscription);
        }

        subscription.UserId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        subscription.P256dh = request.P256dh;
        subscription.Auth = request.Auth;
        await db.SaveChangesAsync();

        return NoContent();
    }

    [HttpDelete("subscribe")]
    public async Task<IActionResult> Unsubscribe(PushUnsubscribeRequest request)
    {
        await db.PushSubscriptions.Where(s => s.Endpoint == request.Endpoint).ExecuteDeleteAsync();
        return NoContent();
    }
}
