import test from 'node:test'
import assert from 'node:assert/strict'
import {firstPlsStream} from '../src/music.js'

test('a SomaFM playlist gives the live stream on its first File line',()=>{
 const pls='[playlist]\nnumberofentries=4\nFile1=https://ice2.somafm.com/groovesalad-256-mp3\nTitle1=SomaFM: Groove Salad\n'
 assert.equal(firstPlsStream(pls),'https://ice2.somafm.com/groovesalad-256-mp3')
})

test('a playlist with no stream gives nothing, so the radio moves on instead of playing nothing',()=>{
 assert.equal(firstPlsStream('[playlist]\nnumberofentries=0\n'),null)
 assert.equal(firstPlsStream(''),null)
})

const tick=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms))

test('the radio plays a SomaFM station by default and shows the artist and song that are playing',async()=>{
 const realFetch=globalThis.fetch,realAudio=globalThis.Audio
 globalThis.fetch=url=>{
  const u=String(url)
  if(u.endsWith('channels.json'))return Promise.resolve({ok:true,json:async()=>({channels:[{id:'groovesalad',title:'Groove Salad',playlists:[{url:'https://api.somafm.com/groovesalad256.pls',format:'mp3'}]}]})})
  if(u.endsWith('.pls'))return Promise.resolve({ok:true,text:async()=>'[playlist]\nnumberofentries=1\nFile1=https://ice2.somafm.com/groovesalad-256-mp3\n'})
  if(u.includes('/songs/'))return Promise.resolve({ok:true,json:async()=>({songs:[{title:'Mahalo',artist:'Steve Cobby'}]})})
  return Promise.resolve({ok:false})
 }
 const audios=[]
 globalThis.Audio=class{constructor(src){this.src=src;this.volume=1;audios.push(this)}play(){return Promise.resolve()}pause(){}removeAttribute(){}load(){}}
 const {createMusic}=await import('../src/music.js')
 const seen=[]
 try{
  const m=createMusic()
  m.onTrack(track=>seen.push(track))
  m.setEnabled(true);await tick(60)
  assert.equal(audios.at(-1).src,'https://ice2.somafm.com/groovesalad-256-mp3','plays the live stream')
  assert.deepEqual(seen.at(-1),{title:'Mahalo',creator:'Steve Cobby',license:'SomaFM',url:'https://somafm.com/groovesalad/'})
  m.setEnabled(false)
 }finally{globalThis.fetch=realFetch;globalThis.Audio=realAudio}
})
