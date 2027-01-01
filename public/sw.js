// Only for the notices of OmniDrop (lib/omnidrop/sound.ts): a tap brings its tab to the front.
// It never touches the network nor keeps a copy of a page.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((tabs) => (tabs[0] ? tabs[0].focus() : self.clients.openWindow(event.notification.data || "/"))),
  );
});
