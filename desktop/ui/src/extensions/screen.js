// Shares a screen or a window from the app's own screens the way servers do.
// The sound of the app is never in it.

export const shareScreen = async (devices) => {
  // puts the app's own picker in place
  await import('../../../app/inject/screen-share.js');

  return navigator.mediaDevices.getDisplayMedia({
    video: { cursor: devices.screenCursor },
    audio: devices.shareSystemAudio
  });
};
