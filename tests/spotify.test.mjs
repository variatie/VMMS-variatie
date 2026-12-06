import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js = name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('Premium accepts only a Spotify playlist, album or track URL',()=>{
  const window={};
  runInNewContext(js('spotify-premium.js'),{window,URL,document:{currentScript:{src:'https://variatie.github.io/VMMS-variatie/spotify-premium.js'}}});
  const parse=window.VMMS_SPOTIFY.spotifyUri, id='1234567890123456789012';
  assert.equal(parse('https://open.spotify.com/intl-nl/playlist/'+id+'?si=abc'),'spotify:playlist:'+id);
  for (const url of ['https://open.spotify.com.evil.test/track/'+id,'https://u@open.spotify.com/track/'+id,'https://open.spotify.com/episode/'+id,'http://open.spotify.com/track/'+id]) assert.equal(parse(url),'');
});

test('callback removes query before sending its code and rejects invalid state',()=>{
  for (const [search,count] of [['?state='+'a'.repeat(64)+'&code=sample',1],['?state=bad&code=x',0],['?state='+'b'.repeat(64)+'&error=access_denied',1]]) {
    let removed=false, messages=[];
    class BroadcastChannel {
      postMessage(data){assert.equal(removed,true);messages.push(data);}
      close(){}
    }
    runInNewContext(js('spotify-callback.js'),{window:{BroadcastChannel},BroadcastChannel,URLSearchParams,location:{search,pathname:'/spotify-callback.html'},history:{replaceState(){removed=true;}},document:{getElementById(){return {};}}});
    assert.equal(messages.length,count);
    if(count) assert.equal(messages[0].code,search.includes('error') ? null : 'sample');
  }
});

test('favorite import keeps only unique, named Spotify playlist IDs',()=>{
  const window={};
  runInNewContext(js('spotify-premium.js'),{window,URL,document:{currentScript:{src:'https://variatie.github.io/VMMS-variatie/spotify-premium.js'}}});
  const parse=window.VMMS_SPOTIFY.favoritesInHash,id='1234567890123456789012';
  const imported=parse('#spotify-favorieten='+encodeURIComponent(JSON.stringify([[' Testlijst ',id],['Herhaling',id],['Geen URL','https://other.invalid'],['',id]])));
  assert.equal(JSON.stringify(imported),JSON.stringify([['Testlijst',id]]));
  assert.equal(parse('#spotify-favorieten=%x').length,0);
  assert.equal(parse('#vertrek=52,6').length,0);
});
