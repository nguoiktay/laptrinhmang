using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ChatApp.Controllers;

[ApiController, Authorize, Route("api/files")]
public class FilesController(IWebHostEnvironment env) : ControllerBase
{
    private static readonly HashSet<string> ImageExts = [".jpg", ".jpeg", ".png", ".gif", ".webp"];
    private static readonly HashSet<string> AllowedExts = [".jpg", ".jpeg", ".png", ".gif", ".webp", ".pdf", ".txt", ".zip", ".doc", ".docx", ".xls", ".xlsx"];

    [HttpPost]
    public async Task<IActionResult> Upload(IFormFile? file)
    {
        if (file == null || file.Length == 0)
            return BadRequest(new { error = "Chưa chọn tệp" });
        if (file.Length > 5 * 1024 * 1024)
            return BadRequest(new { error = "Tệp tối đa 5 MB" });

        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!AllowedExts.Contains(ext))
            return BadRequest(new { error = "Định dạng tệp không được hỗ trợ" });

        var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var dir = Path.Combine(root, "uploads");
        Directory.CreateDirectory(dir);

        var storedName = Guid.NewGuid().ToString("N") + ext;
        var path = Path.Combine(dir, storedName);

        await using var stream = System.IO.File.Create(path);
        await file.CopyToAsync(stream);

        return Ok(new
        {
            url = "/uploads/" + storedName,
            name = Path.GetFileName(file.FileName),
            isImage = ImageExts.Contains(ext)
        });
    }
}

