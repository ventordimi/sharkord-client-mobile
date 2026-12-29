// A webview on Android can not share the screen, and some say they could. The client hides
// its button without this.

if (navigator.mediaDevices?.getDisplayMedia) {
  Object.defineProperty(MediaDevices.prototype, 'getDisplayMedia', { value: undefined });
}
