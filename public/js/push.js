async function initPushNotifications(button = document.getElementById('enablePushBtn')) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    if (button) {
      button.disabled = true;
      button.textContent = 'ALERTS UNSUPPORTED';
    }
    return;
  }

  const previousText = button?.textContent || 'ENABLE ALERTS';
  if (button) {
    button.disabled = true;
    button.textContent = 'CONNECTING...';
  }

  try {
    // Ask while the user gesture is still active; mobile browsers may reject delayed prompts.
    const permission = Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
    if (permission !== 'granted') {
      if (button) button.textContent = permission === 'denied' ? 'ALLOW IN BROWSER SETTINGS' : previousText;
      return;
    }

    const reg = await navigator.serviceWorker.ready;
    const response = await fetch('/api/vapidPublicKey');
    if (!response.ok) throw new Error(`Could not load push key (${response.status})`);
    const vapidPublicKey = (await response.text()).trim();
    if (!vapidPublicKey) throw new Error('Push key is not configured on the server');

    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
      });
    }

    const saveResponse = await fetch('/api/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
      headers: { 'Content-Type': 'application/json' }
    });
    if (!saveResponse.ok) throw new Error(`Could not save push subscription (${saveResponse.status})`);
    if (button) button.textContent = 'ALERTS ON';
  } catch (error) {
    console.error('Push notification setup failed:', error);
    if (button) button.textContent = 'ALERT SETUP FAILED';
  } finally {
    if (button) button.disabled = false;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from(rawData, character => character.charCodeAt(0));
}

// Socket.IO provides the live browser-to-server and server-to-browser bridge.
let socket = null;
if (typeof io !== 'undefined') {
  socket = io();
  socket.on('connect', () => console.log('Socket connected'));
  socket.on('connect_error', (error) => console.error('Socket connection failed:', error.message));
}
