(() => {
  'use strict';
  function spotifyEmbed(text){
    try{
      const url=new URL(text.trim());
      const found=url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(track|playlist|album|episode|show)\/([A-Za-z0-9]{22})\/?$/);
      if(url.origin==='https://open.spotify.com'&&!url.username&&!url.password&&found){
        return 'https://open.spotify.com/embed/'+found[1]+'/'+found[2];
      }
    }catch{}
    return '';
  }
  let shell,audio,status,blob,frame,folder;
  function reset(){
    if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;}
    if(blob)URL.revokeObjectURL(blob);
    blob=null;frame?.remove();frame=null;
    if(status)status.textContent='Geen media geladen.';
  }
  function mount(root){
    if(!root)return;
    if(!shell){
      shell=document.createElement('section');
      shell.className='vmms-music-layout';
      window.VMMS_SPOTIFY?.mount(shell);
      const fallback=document.createElement('section');
      fallback.className='card vmms-music';
      shell.append(fallback);
      fallback.innerHTML=`<h3>Offline muziek of Spotify-preview</h3>
        <p>Kies een lokaal audiobestand, of plak een Spotify-link. Er wordt geen bibliotheek opgeslagen.</p>
        <label>Lokaal audiobestand <input type="file" accept="audio/*,.mp3,.ogg,.wav,.m4a,.flac"></label>
        <audio controls preload="metadata" hidden></audio>
        <form class="vmms-music-url"><label>Spotify-link <input type="url" required placeholder="https://open.spotify.com/…"></label> <button type="submit" class="btn">Laad speler</button></form>
        <div data-spotify-player></div>
        <p role="status">Geen media geladen.</p>
        <button type="button" class="btn secondary" data-stop-media>Sluit speler</button>
        <a class="btn secondary" href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer">Open Spotify</a>
        <p class="muted">Lokale bestanden werken offline. Spotify bepaalt of de ingebouwde speler een voorproefje of het hele nummer laat horen. Gebruik de webspeler als een nummer hier niet volledig afspeelt.</p>`;
      status=fallback.querySelector('[role=status]');audio=shell.querySelector('audio');folder=shell.querySelector('[data-spotify-player]');
      const fileInput=shell.querySelector('[type=file]'),form=fallback.querySelector('form');
      fileInput.onchange=()=>{
        const file=fileInput.files?.[0];fileInput.value='';
        if(!file)return;
        if(!(/^audio\//.test(file.type)||(!file.type&&/\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name)))){
          status.textContent='Kies een audiobestand.';return;
        }
        reset();window.VMMS_SPOTIFY?.pauseForFallback();blob=URL.createObjectURL(file);audio.src=blob;audio.hidden=false;status.textContent=file.name;
      };
      audio.onerror=()=>{if(blob)status.textContent='Dit audiobestand kan deze browser niet afspelen.';};
      form.onsubmit=event=>{
        event.preventDefault();
        const url=spotifyEmbed(form.querySelector('input').value);
        if(!url){status.textContent='Plak een directe link van open.spotify.com naar een nummer, album, playlist of podcast.';return;}
        reset();window.VMMS_SPOTIFY?.pauseForFallback();
        frame=document.createElement('iframe');frame.title='Spotify-speler';frame.width='100%';
        frame.height=/\/embed\/(playlist|album|show)\//.test(url)?'352':'152';frame.allow='autoplay; encrypted-media';
        frame.referrerPolicy='no-referrer';frame.src=url;folder.append(frame);
        status.textContent='Gebruik de afspeelknop in de Spotify-speler.';
      };
      shell.querySelector('[data-stop-media]').onclick=reset;
    }
    if(!root.contains(shell))root.replaceChildren(shell);
  }
  window.VMMS_COMPACT_MUSIC={mount,reset(){reset();window.VMMS_SPOTIFY?.disconnect();},stopFallback:reset,spotifyEmbed};
})();
