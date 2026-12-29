// Calls of a server behind a proxy. The browser sends UDP around the proxy, so
// only the TCP ways to the server are left, and those go through it.

if (window.__sharkordHost.config.pictureUrl) {
  const isTcp = (candidate) => !candidate || /^(a=)?candidate:\S+ \d+ tcp /i.test(candidate);

  const withoutUdp = (sdp) =>
    sdp
      ?.split(/(?<=\n)/)
      .filter((line) => !line.startsWith('a=candidate:') || isTcp(line))
      .join('');

  // servers that are only asked over UDP
  const withoutStun = (configuration) => ({
    ...configuration,
    iceServers: (configuration?.iceServers ?? [])
      .map((server) => ({
        ...server,
        urls: [server.urls].flat().filter((url) => /^turns?:.*[?&]transport=tcp/i.test(url))
      }))
      .filter(({ urls }) => urls.length > 0)
  });

  const Original = window.RTCPeerConnection;

  window.RTCPeerConnection = class RTCPeerConnection extends Original {
    constructor(configuration, ...rest) {
      super(withoutStun(configuration), ...rest);
    }

    setConfiguration(configuration) {
      return super.setConfiguration(withoutStun(configuration));
    }

    setRemoteDescription(description) {
      return super.setRemoteDescription({
        type: description.type,
        sdp: withoutUdp(description.sdp)
      });
    }

    addIceCandidate(candidate) {
      return isTcp(candidate?.candidate) ? super.addIceCandidate(candidate) : Promise.resolve();
    }
  };
}
