self.addEventListener("push", (event) => {
  let payload = { title: "Interface BI BP", body: "Nova notificação." };
  try {
    payload = event.data.json();
  } catch {
    // payload não veio como JSON — usa o texto puro no corpo
    if (event.data) payload.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons.svg",
      badge: "/icons.svg",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("/"));
});
