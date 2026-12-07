import {forgeEnvironment} from './forge-config.js';

// The browser holds only a temporary Google credential. Firebase verifies it
// again in the desktop WebView; no tokens are stored in the callback browser.
export async function startGoogleBridge({mode,authPort,loadSDK=()=>import('./sdk.js'),timeout=175000}) {
 const button=document.querySelector('#google'),status=document.querySelector('#state'),cancel=document.querySelector('#cancel');
 let closed=false,busy=false,auth,sdk;
 const explain=error=>error.code==='auth/popup-closed-by-user'?'Google sign-in cancelled. You can try again.':error.code==='auth/unauthorized-domain'?'This sign-in address is not authorized in Firebase. Return to ScribeForge and report this message.':error.code==='auth/popup-blocked'?'The browser blocked the Google window. Allow popups for this page and try again.':error.message||'Google sign-in could not start. Try again.';
 const end=()=>{closed=true;button.disabled=true;cancel.disabled=true;clearTimeout(timer);};
 const timer=setTimeout(()=>{end();status.textContent='Sign-in expired. Return to ScribeForge and try again.';},timeout);
 cancel.onclick=async()=>{if(closed)return;end();status.textContent='Sign-in cancelled. Return to ScribeForge.';try{await fetch('./cancel',{method:'POST'});}catch{}if(auth)await sdk.signOut(auth).catch(()=>{});};
 async function initialize(){
  button.disabled=true;status.textContent='Preparing secure Google sign-in…';
  try{
   sdk=await loadSDK();if(closed)return;
   const environment=forgeEnvironment(mode),app=sdk.initializeApp(environment.config,'scribeforge-loopback');
   // Do not initialize default IndexedDB/local persistence and then await a
   // switch: storage initialization can stall before a click handler exists.
   auth=sdk.initializeAuth(app,{persistence:sdk.inMemoryPersistence,popupRedirectResolver:sdk.browserPopupRedirectResolver});
   if(environment.emulator)sdk.connectAuthEmulator(auth,`http://127.0.0.1:${authPort}`,{disableWarnings:true});
   button.textContent='Continue with Google';button.disabled=false;status.textContent='';
   button.onclick=async()=>{
    if(closed||busy)return;busy=true;button.disabled=true;status.textContent='Complete sign-in in the Google window. You can close that window to cancel.';
    try{
     const result=await sdk.signInWithPopup(auth,new sdk.GoogleAuthProvider());if(closed)return;
     const credential=sdk.GoogleAuthProvider.credentialFromResult(result);
     if(!credential?.idToken)throw new Error('Google did not return an identity credential. Return to ScribeForge and try again.');
     const response=await fetch('./credential',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:credential.idToken})});
     if(!response.ok)throw new Error('The desktop sign-in session expired. Return to ScribeForge and try again.');
     end();status.textContent='Signed in. Return to ScribeForge.';
    }catch(error){if(!closed)status.textContent=explain(error);}
    finally{busy=false;if(!closed)button.disabled=false;if(auth)await sdk.signOut(auth).catch(()=>{});}
   };
  }catch(error){if(closed)return;status.textContent='Could not prepare Google sign-in: '+explain(error);button.textContent='Try again';button.disabled=false;button.onclick=initialize;}
 }
 await initialize();
 return {cancel:()=>cancel.click()};
}
