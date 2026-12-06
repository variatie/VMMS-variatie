(() => {
  'use strict';
  const clientPattern = /^[a-f0-9]{32}$/i;
  const callback = new URL('spotify-callback.html', document.currentScript.src).href;
  const key = 'vmms_spotify_client_v1';
  const scope = 'streaming user-read-email user-read-private user-modify-playback-state';
  const opaque = () => [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
  let ui, request, player, deviceId, tokens, clientId, sdk, refreshTask, epoch = 0, pendingAction = false, playing = false;
  let mini, trackText = 'Geen nummer geselecteerd', hasTrack = false;
  function msg(text) { if (ui) ui.querySelector('[data-sp-status]').textContent = text; }
  const favoriteKey = 'vmms_spotify_favorites_v1';
  const favoriteHash = '#spotify-favorieten=';
  let favorites = [];
  function cleanFavorites(list) {
    if (!Array.isArray(list)) return [];
    const result = [], seen = new Set();
    for (const pair of list.slice(0,30)) {
      if (!Array.isArray(pair)) continue;
      const [name,id] = pair;
      if (typeof name !== 'string' || typeof id !== 'string' || !/^[a-z0-9]{22}$/i.test(id) || seen.has(id)) continue;
      const label = name.trim().slice(0,60);
      if (!label || /[\u0000-\u001f\u007f]/.test(label)) continue;
      seen.add(id); result.push([label,id]);
    }
    return result;
  }
  function favoritesInHash(hash) {
    if (!hash.startsWith(favoriteHash) || hash.length > 4200) return [];
    try { return cleanFavorites(JSON.parse(decodeURIComponent(hash.slice(favoriteHash.length)))); } catch { return []; }
  }
  try { favorites = cleanFavorites(JSON.parse(localStorage.getItem(favoriteKey) || '[]')); } catch {}
  function saveFavorites(next) {
    const cleaned = cleanFavorites(next);
    try { localStorage.setItem(favoriteKey,JSON.stringify(cleaned)); } catch { msg('Chrome kan de favorieten niet bewaren.'); return false; }
    favorites = cleaned; renderFavorites(); miniInputs();
    return true;
  }
  function listButtons(root, inMini, openMusic) {
    root.replaceChildren();
    for (const [name,id] of favorites) {
      const row = document.createElement('span');
      row.className = 'vmms-spotify-favorite';
      const choose = document.createElement('button');
      choose.type = 'button'; choose.className = 'btn secondary'; choose.textContent = name;
      choose.setAttribute('aria-label','Speel '+name);
      choose.onclick = () => {
        if (inMini && !deviceId) openMusic();
        if (!ui) return;
        ui.querySelector('[data-sp-link]').value = 'https://open.spotify.com/playlist/'+id;
        if (deviceId) action('link'); else msg('Verbinden met Spotify om '+name+' af te spelen.');
      };
      row.append(choose);
      if (!inMini) {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.className = 'btn secondary'; remove.textContent = '×';
        remove.setAttribute('aria-label','Verwijder '+name);
        remove.onclick = () => saveFavorites(favorites.filter(([,itemId])=>id!==itemId));
        row.append(remove);
      }
      root.append(row);
    }
    root.hidden = !favorites.length;
  }
  function renderFavorites() {
    if (ui) listButtons(ui.querySelector('[data-sp-favorites]'),false);
    if (mini) listButtons(mini.querySelector('[data-mini-favorites]'),true,miniOpen);
  }
  function showImport() {
    if (!ui) return;
    const incoming = favoritesInHash(location.hash);
    const panel = ui.querySelector('[data-sp-import]');
    panel.hidden = !incoming.length;
    if (!incoming.length) return;
    panel.querySelector('p').textContent = incoming.map(([name])=>name).join(' · ');
    panel.querySelector('button').onclick = () => {
      if (saveFavorites([...incoming,...favorites])) {
        history.replaceState(null,'',location.pathname+location.search);
        panel.hidden = true;
        msg('Favorieten bewaard in deze browser.');
      }
    };
  }
  let miniOpen;
  function miniInputs() {
    if (!mini) return;
    let configured = Boolean(clientId);
    try { configured ||= clientPattern.test(localStorage.getItem(key) || ''); } catch {}
    mini.hidden = !configured && !favorites.length;
    mini.querySelector('[data-mini-heading]').textContent = deviceId ? trackText : 'Spotify is niet verbonden';
    mini.querySelector('[data-mini-controls]').hidden = !deviceId || !hasTrack;
    mini.querySelectorAll('[data-mini-controls] button').forEach(button => button.disabled = pendingAction);
    mini.querySelector('[data-mini-toggle]').textContent = playing ? 'Pauze' : 'Afspelen';
    mini.querySelector('[data-mini-open]').textContent = deviceId ? 'Open Muziek' : 'Naar Spotify-koppeling';
  }
  function mountMini(root, openMusic) {
    if (!root || root.contains(mini)) return;
    miniOpen = openMusic;
    mini = document.createElement('section');
    mini.className = 'vmms-spotify-mini';
    mini.setAttribute('aria-label','Spotify op het startscherm');
    mini.innerHTML = `<div class="vmms-spotify-mini-info"><b>Spotify Premium</b><span data-mini-heading></span></div>
      <div class="vmms-spotify-mini-controls" data-mini-controls hidden>
        <button type="button" class="btn secondary" data-mini-prev>Vorige</button>
        <button type="button" class="btn" data-mini-toggle>Afspelen</button>
        <button type="button" class="btn secondary" data-mini-next>Volgende</button>
      </div>
      <button type="button" class="btn secondary" data-mini-open>Open Muziek</button><div class="vmms-spotify-favorites" data-mini-favorites hidden></div>`;
    mini.querySelector('[data-mini-open]').onclick = openMusic;
    for (const kind of ['prev','toggle','next']) mini.querySelector('[data-mini-'+kind+']').onclick = () => action(kind);
    root.replaceChildren(mini);
    renderFavorites(); miniInputs();
  }
  function inputs() {
    miniInputs();
    if (!ui) return;
    ui.querySelector('[data-sp-login]').disabled = Boolean(request || tokens);
    ui.querySelector('[data-sp-id]').disabled = Boolean(request || tokens);
    ui.querySelector('[data-sp-logout]').hidden = !(tokens || request);
    ui.querySelectorAll('[data-sp-player] button').forEach(button => button.disabled = !deviceId || pendingAction);
    ui.querySelector('[data-sp-toggle]').textContent = playing ? 'Pauze' : 'Afspelen';
  }
  function closeRequest() {
    if (!request) return;
    clearTimeout(request.timer);
    request.channel.close();
    try { request.popup.close(); } catch {}
    request = null;
  }
  function disconnect(text = 'Spotify is niet verbonden.') {
    epoch++;
    closeRequest();
    const old = player;
    player = deviceId = tokens = refreshTask = null;
    playing = pendingAction = false;
    try { old?.disconnect(); } catch {}
    hasTrack = false;
    trackText = 'Geen nummer geselecteerd';
    if (ui) ui.querySelector('[data-sp-track]').textContent = trackText;
    msg(text); inputs();
  }
  async function getTokens(params, signal) {
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method:'POST', body:new URLSearchParams(params), credentials:'omit', cache:'no-store', redirect:'error', signal
    });
    if (!response.ok) throw new Error('spotify-token');
    const data = await response.json();
    if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new Error('spotify-token');
    return {access:data.access_token, refresh:data.refresh_token, expiry:Date.now() + 1000 * data.expires_in};
  }
  async function access() {
    if (!tokens) throw new Error('spotify-token');
    if (tokens.expiry > Date.now() + 45000) return tokens.access;
    const generation = epoch;
    if (!refreshTask) {
      refreshTask = getTokens({grant_type:'refresh_token',client_id:clientId,refresh_token:tokens.refresh || ''}, AbortSignal.timeout(12000))
        .then(next => {
          if (epoch !== generation) throw new Error('spotify-cancelled');
          tokens = {...next, refresh:next.refresh || tokens.refresh};
          return tokens.access;
        }).finally(() => { if (epoch === generation) refreshTask = null; });
    }
    return refreshTask;
  }
  function loadSdk() {
    if (window.Spotify?.Player) return Promise.resolve();
    if (!sdk) sdk = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      const fail = () => {
        clearTimeout(timer);
        script.remove(); sdk = null;
        delete window.onSpotifyWebPlaybackSDKReady;
        reject(new Error('spotify-sdk'));
      };
      const timer = setTimeout(fail,15000);
      window.onSpotifyWebPlaybackSDKReady = () => {
        clearTimeout(timer);
        delete window.onSpotifyWebPlaybackSDKReady;
        resolve();
      };
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.referrerPolicy = 'no-referrer';
      script.onerror = fail;
      document.head.append(script);
    });
    return sdk;
  }
  async function startPlayer(generation) {
    await loadSdk();
    if (generation !== epoch) return;
    const instance = new window.Spotify.Player({
      name:'VMMS Variatie', volume:0.65, enableMediaSession:true,
      getOAuthToken: cb => access().then(t => { if (epoch === generation) cb(t); })
        .catch(() => { if (epoch === generation) disconnect('Spotify-sessie verlopen. Verbind opnieuw.'); })
    });
    player = instance;
    const on = (event,fn) => instance.addListener(event, payload => {
      if (epoch === generation && player === instance) fn(payload || {});
    });
    on('ready',({device_id}) => {
      deviceId = device_id; inputs();
      msg('Verbonden. Plak een playlist, album of nummer, of kies ‘VMMS Variatie’ in Spotify Connect.');
    });
    on('not_ready',() => { deviceId = null; inputs(); msg('Spotify is niet bereikbaar. Controleer je internetverbinding.'); });
    on('player_state_changed',state => {
      const track = state?.track_window?.current_track;
      hasTrack = Boolean(track);
      playing = Boolean(track && !state.paused);
      trackText = track ? [track.name,track.artists?.map(x=>x.name).join(', ')].filter(Boolean).join(' · ') : 'Geen nummer geselecteerd';
      ui.querySelector('[data-sp-track]').textContent = trackText;
      inputs();
    });
    on('account_error',() => disconnect('Spotify accepteert dit account niet als Premium-account voor de speler.'));
    on('authentication_error',() => disconnect('Spotify heeft de sessie geweigerd. Verbind opnieuw.'));
    on('initialization_error',() => disconnect('Spotify kon audio niet starten. Controleer of beveiligde inhoud toegestaan is in Chrome.'));
    on('playback_error',() => msg('Spotify kon dit niet afspelen. Probeer opnieuw of open de officiële webspeler.'));
    on('autoplay_failed',() => msg('Chrome blokkeerde automatisch afspelen. Klik op Afspelen om te starten.'));
    let timer;
    try {
      const connected = await Promise.race([instance.connect(),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),15000);})]);
      if (!connected && epoch === generation) disconnect('Spotify kan niet verbinden. Probeer opnieuw.');
    } finally { clearTimeout(timer); }
  }
  async function login() {
    const value = ui.querySelector('[data-sp-id]').value.trim();
    if (!clientPattern.test(value)) { msg('Vul de Client ID in uit het Spotify Developer Dashboard. Geen Client Secret.'); return; }
    if (!window.BroadcastChannel || !crypto.subtle) { msg('Open VMMS in een actuele Chrome-browser.'); return; }
    const popup = window.open('about:blank','_blank','popup,width=520,height=720');
    if (!popup) { msg('Chrome blokkeerde het inlogvenster. Sta pop-ups voor VMMS toe en probeer opnieuw.'); return; }
    popup.opener = null;
    const state = opaque(), verifier = opaque(), generation = ++epoch;
    clientId = value;
    try { localStorage.setItem(key,value); } catch {}
    const channel = new BroadcastChannel('vmms-spotify-' + state);
    request = {channel,popup,timer:setTimeout(() => {
      if (epoch === generation) disconnect('Geen antwoord van Spotify. Klik opnieuw op Verbinden.');
    }, 180000)};
    inputs(); msg('Rond het inloggen af in het Spotify-venster.');
    channel.onmessage = async ({data}) => {
      if (epoch !== generation || !request || data?.state !== state) return;
      closeRequest();
      ui.querySelector('[data-sp-login]').disabled = true;
      ui.querySelector('[data-sp-id]').disabled = true;
      if (typeof data.code !== 'string' || !data.code || data.code.length > 4096) { disconnect('Spotify is niet gekoppeld. Je kunt opnieuw verbinden.'); return; }
      msg('Spotify-speler wordt gestart…');
      try {
        const next = await getTokens({grant_type:'authorization_code',code:data.code,redirect_uri:callback,client_id:value,code_verifier:verifier}, AbortSignal.timeout(12000));
        if (epoch !== generation) return;
        tokens = next; inputs();
        await startPlayer(generation);
      } catch {
        if (epoch === generation) disconnect('Spotify koppelen is niet gelukt. Controleer de Client ID en de terugkeer-URL in het Dashboard.');
      }
    };
    try {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
      const challenge = btoa(String.fromCharCode(...digest)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
      if (epoch !== generation) return;
      const auth = new URL('https://accounts.spotify.com/authorize');
      auth.search = new URLSearchParams({client_id:value,response_type:'code',redirect_uri:callback,state,scope,code_challenge_method:'S256',code_challenge:challenge});
      popup.location.replace(auth.href);
    } catch { if (epoch === generation) disconnect('Spotify-venster kon niet worden geopend. Probeer opnieuw.'); }
  }
  function spotifyUri(text) {
    try {
      const url = new URL(text.trim());
      const m = url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/);
      return url.origin === 'https://open.spotify.com' && !url.username && !url.password && m ? 'spotify:'+m[1]+':'+m[2] : '';
    } catch { return ''; }
  }
  async function action(kind) {
    if (!player || !deviceId || pendingAction) return;
    const generation = epoch, instance = player, target = deviceId;
    const uri = kind === 'link' ? spotifyUri(ui.querySelector('[data-sp-link]').value) : null;
    if (kind === 'link' && !uri) { msg('Plak een open.spotify.com-link naar een nummer, album of playlist.'); return; }
    pendingAction = true; inputs();
    try {
      // Keep browser activation tied to the click, not the later HTTP response.
      if (kind === 'link' || kind === 'toggle') await instance.activateElement();
      if (epoch !== generation) return;
      if (kind === 'link') {
        window.VMMS_COMPACT_MUSIC?.stopFallback();
        const token = await access();
        if (epoch !== generation) return;
        const body = uri.startsWith('spotify:track:') ? {uris:[uri]} : {context_uri:uri};
        const response = await fetch('https://api.spotify.com/v1/me/player/play?device_id='+encodeURIComponent(target),{
          method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)
        });
        if (epoch !== generation) return;
        if (!response.ok) {
          msg(response.status === 404 ? 'Kies ‘VMMS Variatie’ in Spotify Connect en probeer opnieuw.' : 'Spotify kan deze link nu niet afspelen. Probeer de officiële webspeler.');
          return;
        }
      } else {
        const state = await instance.getCurrentState();
        if (epoch !== generation) return;
        if (!state?.track_window?.current_track) { msg('Start eerst een playlist of nummer, of kies ‘VMMS Variatie’ in Spotify Connect.'); return; }
        if (kind === 'toggle') {
          if (state.paused) window.VMMS_COMPACT_MUSIC?.stopFallback();
          await instance.togglePlay();
        }
        if (kind === 'prev') await instance.previousTrack();
        if (kind === 'next') await instance.nextTrack();
      }
      if (epoch === generation) msg('Verbonden met Spotify Premium.');
    } catch {
      if (epoch === generation) msg('Spotify reageert niet. Probeer het nog eens of verbind opnieuw.');
    } finally {
      if (epoch === generation) { pendingAction = false; inputs(); }
    }
  }
  function mount(root) {
    if (!root || ui) return;
    ui = document.createElement('section');
    ui.className = 'card vmms-spotify';
    ui.innerHTML = `<h3>Spotify Premium</h3>
      <p>Speel volledige nummers af met je eigen account. Je logt in bij Spotify.</p>
      <details data-sp-setup><summary>Eenmalige instelling</summary>
      <p>Gebruik de Client ID van jouw app in het <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer">Spotify Developer Dashboard</a>. Zet bij de app Web API en Web Playback SDK aan. Voeg onderstaande URL toe bij Redirect URIs.</p>
      <label>Redirect URI <input data-sp-callback readonly></label>
      <label>Client ID <input data-sp-id autocomplete="off" spellcheck="false" maxlength="32"></label>
      <p>Geen wachtwoord of Client Secret nodig. Alleen de Client ID blijft op dit apparaat staan; de aanmelding geldt voor dit tabblad tot je het sluit of VMMS vergrendelt.</p>
      </details>
      <div class="vmms-spotify-actions"><button type="button" class="btn" data-sp-login>Verbind met Spotify</button>
      <button type="button" class="btn secondary" data-sp-logout hidden>Verbreek verbinding</button></div>
      <div class="vmms-spotify-deck" data-sp-player>
        <p data-sp-track>Geen nummer geselecteerd</p>
        <div class="vmms-spotify-actions">
          <button type="button" class="btn secondary" data-sp-prev disabled>Vorige</button>
          <button type="button" class="btn" data-sp-toggle disabled>Afspelen</button>
          <button type="button" class="btn secondary" data-sp-next disabled>Volgende</button>
        </div>
        <form><label>Spotify-link <input type="url" required data-sp-link placeholder="https://open.spotify.com/…"></label>
          <button type="submit" class="btn secondary" disabled>Speel deze link</button></form>
      </div>
      <h4>Favoriete afspeellijsten</h4>
      <section data-sp-import hidden><p></p><button type="button" class="btn">Bewaar deze favorieten</button></section>
      <div class="vmms-spotify-favorites" data-sp-favorites hidden></div>
      <details><summary>Voeg een favoriet toe</summary>
        <form data-sp-add><label>Naam van de afspeellijst <input data-sp-fav-name required maxlength="60"></label>
          <label>Spotify-playlistlink <input data-sp-fav-link required type="url"></label>
          <button type="submit" class="btn secondary">Bewaar favoriet</button></form>
      </details>
      <p data-sp-status role="status">Spotify is niet verbonden.</p>`;
    ui.querySelector('[data-sp-callback]').value = callback;
    const field = ui.querySelector('[data-sp-id]');
    try { field.value = localStorage.getItem(key) || ''; } catch {}
    ui.querySelector('[data-sp-setup]').open = !clientPattern.test(field.value);
    ui.querySelector('[data-sp-login]').onclick = login;
    ui.querySelector('[data-sp-logout]').onclick = () => disconnect();
    for(const kind of ['prev','toggle','next']) ui.querySelector('[data-sp-'+kind+']').onclick = () => action(kind);
    ui.querySelector('form').onsubmit = event => { event.preventDefault(); action('link'); };
    ui.querySelector('[data-sp-add]').onsubmit = event => {
      event.preventDefault();
      const f = event.currentTarget;
      const link = spotifyUri(f.querySelector('[data-sp-fav-link]').value);
      const label = f.querySelector('[data-sp-fav-name]').value;
      const addition = link.startsWith('spotify:playlist:') && cleanFavorites([[label,link.split(':')[2]]])[0];
      if (!addition) { msg('Kies een naam en plak een geldige Spotify-playlistlink.'); return; }
      if (favorites.length >= 30 && !favorites.some(([,id])=>id===addition[1])) { msg('Verwijder eerst een favoriet; maximaal 30 per browser.'); return; }
      if (saveFavorites([...favorites.filter(([,id])=>id!==addition[1]),addition])) { f.reset(); msg('Afspeellijst bewaard.'); }
    };
    root.append(ui);
    renderFavorites(); showImport();
    window.addEventListener('hashchange',showImport);
  }
  function pauseForFallback() {
    if (player && deviceId && playing) player.pause().catch(() => {});
  }
  window.VMMS_SPOTIFY = {mount,mountMini,disconnect,spotifyUri,pauseForFallback,favoritesInHash};
})();
