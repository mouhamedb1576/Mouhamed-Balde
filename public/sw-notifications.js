// Service Worker handler for Le Labyrinthe Kolda call & chat notifications.
// Loaded via Workbox importScripts so tapping a notification or its action buttons
// opens/focuses the app straight into the incoming call screen.

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const data = (notification && notification.data) || {};
  const rawAction = event.action || 'open';
  const callId = typeof data.callId === 'string' ? data.callId : '';
  const chatConversationId =
    typeof data.chatConversationId === 'string' ? data.chatConversationId : '';
  const chatSenderName =
    typeof data.senderName === 'string' ? data.senderName : '';
  const chatSenderNeighborhood =
    typeof data.senderNeighborhood === 'string' ? data.senderNeighborhood : '';
  const chatSenderIsAdmin = Boolean(data.senderIsAdmin);
  const targetPath = typeof data.url === 'string' && data.url ? data.url : '/';

  if (notification && typeof notification.close === 'function') {
    notification.close();
  }

  // If user tapped "Raccrocher" directly from the top phone banner,
  // notify open app clients cleanly without forcing the screen open.
  if (callId && rawAction === 'decline') {
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            client.postMessage({
              type: 'VOICE_CALL_ACTION',
              action: 'decline',
              callId,
            });
          }
        })
    );
    return;
  }

  const targetUrl = callId
    ? `/?callId=${encodeURIComponent(callId)}&callAction=${encodeURIComponent(rawAction)}`
    : chatConversationId
      ? `/?openChat=${encodeURIComponent(chatConversationId)}`
      : targetPath;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        const sorted = [...clientList].sort((a, b) => {
          const aVis = a.visibilityState === 'visible' ? 1 : 0;
          const bVis = b.visibilityState === 'visible' ? 1 : 0;
          return bVis - aVis;
        });

        for (const client of sorted) {
          if ('focus' in client) {
            try {
              await client.focus();
            } catch {
              // Ignore focus errors on restricted browsers
            }
            if (callId) {
              client.postMessage({
                type: 'VOICE_CALL_ACTION',
                action: rawAction,
                callId,
              });
            } else if (chatConversationId) {
              client.postMessage({
                type: 'OPEN_CHAT_CONVERSATION',
                conversationId: chatConversationId,
                senderName: chatSenderName,
                senderNeighborhood: chatSenderNeighborhood,
                senderIsAdmin: chatSenderIsAdmin,
              });
            } else if (targetPath && 'navigate' in client && client.url !== targetPath) {
              try {
                await client.navigate(targetPath);
              } catch {
                // Ignore navigation error
              }
            }
            return;
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
