using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text.Json;

namespace ChatApp;

public class AppKeys
{
    public string JwtKey { get; set; } = "";
    public string VapidPublicKey { get; set; } = "";
    public string VapidPrivateKey { get; set; } = "";

    public static AppKeys LoadOrCreate(string path)
    {
        if (File.Exists(path))
            return JsonSerializer.Deserialize<AppKeys>(File.ReadAllText(path))!;

        using var ecdsa = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p = ecdsa.ExportParameters(true);

        var keys = new AppKeys
        {
            JwtKey = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(32)),
            VapidPublicKey = Base64Url.EncodeToString([4, .. p.Q.X!, .. p.Q.Y!]),
            VapidPrivateKey = Base64Url.EncodeToString(p.D!)
        };

        File.WriteAllText(path, JsonSerializer.Serialize(keys));
        return keys;
    }
}
