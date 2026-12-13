using System.Text;
using ChatApp;
using ChatApp.Data;
using ChatApp.Hubs;
using ChatApp.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

var keys = AppKeys.LoadOrCreate(Path.Combine(builder.Environment.ContentRootPath, "app-keys.json"));
builder.Services.AddSingleton(keys);

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(
        builder.Configuration.GetConnectionString("Default"),
        sql => sql.UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery)));

builder.Services
    .AddIdentityCore<AppUser>(options =>
    {
        options.Password.RequiredLength = 6;
        options.Password.RequireDigit = false;
        options.Password.RequireUppercase = false;
        options.Password.RequireNonAlphanumeric = false;
    })
    .AddEntityFrameworkStores<AppDbContext>();

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = false,
            ValidateAudience = false,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keys.JwtKey))
        };

        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(accessToken) && context.HttpContext.Request.Path.StartsWithSegments("/hubs/chat"))
                    context.Token = accessToken;
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();
builder.Services.AddControllers();
builder.Services.AddSignalR();

builder.Services.AddSingleton<PresenceTracker>();
builder.Services.AddSingleton<PushQueue>();
builder.Services.AddHostedService<PushWorker>();
builder.Services.AddScoped<ChatService>();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.EnsureCreated();
    EnsureSchema(db);
}

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-store, no-cache"
});
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapHub<ChatHub>("/hubs/chat");

app.Run();

static void EnsureSchema(AppDbContext db)
{
    db.Database.ExecuteSqlRaw("""
        IF COL_LENGTH('AspNetUsers', 'AvatarUrl') IS NULL
            ALTER TABLE AspNetUsers ADD AvatarUrl nvarchar(max) NULL;
        IF COL_LENGTH('Conversations', 'Theme') IS NULL
            ALTER TABLE Conversations ADD Theme nvarchar(300) NULL;
        IF COL_LENGTH('Messages', 'AttachmentUrl') IS NULL
            ALTER TABLE Messages ADD AttachmentUrl nvarchar(max) NULL;
        IF COL_LENGTH('Messages', 'AttachmentName') IS NULL
            ALTER TABLE Messages ADD AttachmentName nvarchar(max) NULL;
        IF COL_LENGTH('Messages', 'EditedAt') IS NULL
            ALTER TABLE Messages ADD EditedAt datetimeoffset NULL;
        IF COL_LENGTH('Messages', 'IsDeleted') IS NULL
            ALTER TABLE Messages ADD IsDeleted bit NOT NULL CONSTRAINT DF_Messages_IsDeleted DEFAULT 0;
        IF OBJECT_ID('Reactions', 'U') IS NULL
        BEGIN
            CREATE TABLE Reactions (
                MessageId bigint NOT NULL,
                UserId nvarchar(450) NOT NULL,
                Emoji nvarchar(16) NOT NULL,
                CONSTRAINT PK_Reactions PRIMARY KEY (MessageId, UserId, Emoji),
                CONSTRAINT FK_Reactions_Messages_MessageId FOREIGN KEY (MessageId) REFERENCES Messages(Id) ON DELETE CASCADE
            );
        END
        """);
}
