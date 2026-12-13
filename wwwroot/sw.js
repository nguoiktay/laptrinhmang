self.addEventListener('push', event => {
    const data = event.data.json();

    event.waitUntil(self.registration.showNotification(data.title, {
        body: data.body,
        tag: 'conversation-' + data.conversationId,
        data: { conversationId: data.conversationId }
    }));
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil(clients.openWindow('/?c=' + event.notification.data.conversationId));
});
