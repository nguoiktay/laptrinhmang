using System.Security.Claims;
using ChatApp.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace ChatApp.Controllers;

[ApiController, Authorize, Route("api/users")]
public class UsersController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public Task<List<UserDto>> Search(string? search)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);

        return db.Users
            .Where(u => u.Id != userId)
            .Where(u => search == null || u.DisplayName.Contains(search) || u.UserName!.Contains(search))
            .OrderBy(u => u.DisplayName)
            .Take(50)
            .Select(u => new UserDto(u.Id, u.UserName!, u.DisplayName, u.AvatarUrl))
            .ToListAsync();
    }
}
