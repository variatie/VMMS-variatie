(() => {
  const params = new URLSearchParams(location.search);
  history.replaceState(null,'',location.pathname);
  const state = params.get('state'), code = params.get('code');
  if (!state || !/^[a-f0-9]{64}$/.test(state) || !window.BroadcastChannel) {
    document.getElementById('result').textContent = 'Geen geldige Spotify-aanmelding. Ga terug naar VMMS en probeer opnieuw.';
    return;
  }
  const channel = new BroadcastChannel('vmms-spotify-' + state);
  channel.postMessage({state, code: code && code.length <= 4096 && !params.has('error') ? code : null});
  channel.close();
})();
