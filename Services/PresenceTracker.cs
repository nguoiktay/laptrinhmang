namespace ChatApp.Services;

public class PresenceTracker
{
    private readonly Dictionary<string, HashSet<string>> connections = [];

    public bool Add(string userId, string connectionId)
    {
        lock (connections)
        {
            if (!connections.TryGetValue(userId, out var set))
                connections[userId] = set = [];
            set.Add(connectionId);
            return set.Count == 1;
        }
    }

    public bool Remove(string userId, string connectionId)
    {
        lock (connections)
        {
            if (!connections.TryGetValue(userId, out var set)) return false;
            set.Remove(connectionId);
            if (set.Count > 0) return false;
            connections.Remove(userId);
            return true;
        }
    }

    public bool IsOnline(string userId)
    {
        lock (connections) return connections.ContainsKey(userId);
    }

    public List<string> GetOnlineUsers()
    {
        lock (connections) return connections.Keys.ToList();
    }

    public List<string> GetConnections(string userId)
    {
        lock (connections) return connections.TryGetValue(userId, out var set) ? set.ToList() : [];
    }
}
