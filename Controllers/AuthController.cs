using System.Security.Claims;
using System.Text;
using ChatApp.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace ChatApp.Controllers;

[ApiController, Route("api/auth")]
public class AuthController(UserManager<AppUser> userManager, AppKeys keys) : ControllerBase
{
    [HttpPost("register")]
    public async Task<IActionResult> Register(RegisterRequest request)
    {
        var displayName = string.IsNullOrWhiteSpace(request.DisplayName) ? request.UserName : request.DisplayName.Trim();
        var user = new AppUser { UserName = request.UserName, DisplayName = displayName };

        var result = await userManager.CreateAsync(user, request.Password);
        if (!result.Succeeded)
            return BadRequest(new { error = string.Join(" ", result.Errors.Select(e => e.Description)) });

        return Ok(CreateLoginResponse(user));
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login(LoginRequest request)
    {
        var user = await userManager.FindByNameAsync(request.UserName);
        if (user == null || !await userManager.CheckPasswordAsync(user, request.Password))
            return BadRequest(new { error = "Sai tên đăng nhập hoặc mật khẩu" });

        return Ok(CreateLoginResponse(user));
    }

    private LoginResponse CreateLoginResponse(AppUser user)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keys.JwtKey));
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Subject = new ClaimsIdentity([
                new Claim(ClaimTypes.NameIdentifier, user.Id),
                new Claim(ClaimTypes.Name, user.DisplayName)
            ]),
            Expires = DateTime.UtcNow.AddDays(7),
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256)
        });

        return new LoginResponse(token, new UserDto(user.Id, user.UserName!, user.DisplayName));
    }
}
