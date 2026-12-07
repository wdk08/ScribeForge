import {test,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
const offset=Number(process.env.SCRIBEFORGE_EMULATOR_PORT_OFFSET??5000),ports={auth:9099+offset,firestore:8080+offset,functions:5001+offset,storage:9199+offset};
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:'+ports.firestore;
const require=createRequire(new URL('../../../../backend/functions/package.json',import.meta.url)),{initializeApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
const db=getFirestore(initializeApp({projectId:'demo-forgestudios'},'scribeforge-auth-tests'));
test.beforeAll(async()=>{await db.doc('config/client').set({cloudSyncEnabled:true,uploadsEnabled:true,publishingEnabled:true,socialEnabled:true,collaborationEnabled:false,messagingEnabled:false});});

async function openAuth(page){await page.goto('/');await page.locator('.forge-account summary').click();await page.getByRole('button',{name:'Sign in / Create account'}).click();}
async function fixture(){
 const child=spawn('cargo',['test','--manifest-path','src-tauri/Cargo.toml','browser_bridge_fixture','--','--ignored','--nocapture'],{cwd:resolve('.'),env:{...process.env,SCRIBEFORGE_AUTH_TEST_PORT:String(ports.auth)},stdio:['ignore','pipe','pipe']});
 let log='';const url=await new Promise((done,reject)=>{const timer=setTimeout(()=>reject(Error('Native callback fixture did not start: '+log.slice(-1000))),45000);const data=chunk=>{log+=chunk;const match=log.match(/AUTH_TEST_URL=(http:\/\/[^\s]+)/);if(match){clearTimeout(timer);done(match[1]);}};child.stdout.on('data',data);child.stderr.on('data',data);child.once('error',reject);});
 return {url,child,close:()=>child.kill()};
}
test.beforeEach(async({context})=>{await context.addInitScript(ports=>{},ports);await context.route('**/*',route=>{const u=new URL(route.request().url());return ['localhost','127.0.0.1','apis.google.com'].includes(u.hostname)?route.continue():route.abort();});});

test('password visibility, confirmation, inline mismatch protection, registration and persisted sign-in',async({page})=>{
 await openAuth(page);const password=page.getByLabel('Password',{exact:true});await expect(password).toHaveAttribute('type','password');await expect(password).toHaveAttribute('autocomplete','current-password');
 await page.getByLabel('Email',{exact:true}).fill('validation@example.com');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByText('Enter your password.',{exact:true})).toBeVisible();
 await password.fill('Private-password-42!');await page.getByRole('button',{name:'Show password',exact:true}).click();await expect(password).toHaveAttribute('type','text');await page.getByRole('button',{name:'Hide password',exact:true}).click();await expect(password).toHaveAttribute('type','password');
 await page.getByRole('button',{name:'Create account',exact:true}).click();const confirm=page.getByLabel('Confirm Password',{exact:true});await expect(confirm).toHaveAttribute('type','password');await expect(confirm).toHaveAttribute('autocomplete','new-password');
 const email='password-'+crypto.randomUUID().slice(0,8)+'@example.test',value='Private-password-42!';
 await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(value);await confirm.fill('different');await page.getByLabel('Username',{exact:true}).fill('pw'+crypto.randomUUID().slice(0,8));
 await expect(page.getByText('Passwords do not match.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Create account',exact:true}).click();
 expect(await page.evaluate(async()=>{const {account}=await import('/app/forge-test.js');return account.user;})).toBeNull();
 await page.getByRole('button',{name:'Show confirm password',exact:true}).click();await expect(confirm).toHaveAttribute('type','text');await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','password');
 await confirm.fill(value);await expect(page.getByText('Passwords do not match.',{exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Create account',exact:true}).click();
 await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Keep local only',exact:true}).click();
 await page.reload();await expect(page.locator('.forge-account summary')).not.toHaveText('Sign in');
 await page.evaluate(async()=>{const {account}=await import('/app/forge-test.js');await account.api.sdk.signOut(account.api.auth);});await openAuth(page);
 await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(value);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('dialog',{name:'ForgeStudios account',exact:true})).toHaveCount(0);
});

test('real native HTTP callback and Google emulator popup hand off a verified credential, then session persists',async({page,context})=>{
 const server=await fixture();let token;try{
  await page.route('**/test-only-secret/credential',async route=>{token=JSON.parse(route.request().postData()).idToken;await route.continue();});
  await page.goto(server.url);await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled();
  const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'Continue with Google'}).click();const popup=await popupPromise;
  await popup.locator('#add-account-button').click();await popup.locator('#email-input').fill('nativegoogle-'+crypto.randomUUID().slice(0,8)+'@example.test');await popup.locator('#display-name-input').fill('Native emulator writer');await popup.locator('#sign-in').click();
  await expect(page.getByRole('status')).toContainText('Signed in. Return to ScribeForge.');expect(token).toBeTruthy();
  const app=await context.newPage();await app.goto('/');const uid=await app.evaluate(async token=>{const {forgeAPI}=await import('/app/forge-test.js');const api=await forgeAPI();return (await api.sdk.signInWithCredential(api.auth,api.sdk.GoogleAuthProvider.credential(token))).user.uid;},token);
  await app.reload();await expect.poll(()=>app.evaluate(async()=>{const {waitForAccount,account}=await import('/app/forge-test.js');await waitForAccount();return account.user?.uid;})).toBe(uid);
 }finally{token=null;server.close();}
});

test('native callback cancellation closes the one-shot listener',async({page})=>{const server=await fixture();try{await page.goto(server.url);const exited=once(server.child,'exit');await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.getByRole('status')).toContainText('cancelled');expect((await exited)[0]).toBe(0);}finally{server.close();}});

test('bridge initialization errors, popup errors and expiry are visible rather than inert controls',async({page})=>{
 await page.goto('/');await page.evaluate(()=>document.body.innerHTML='<button id="google" disabled>Continue with Google</button><button id="cancel">Cancel</button><p id="state" role="status"></p>');
 await page.evaluate(async()=>{const {startGoogleBridge}=await import('/app/forge-test.js');await startGoogleBridge({mode:'emulator',authPort:19099,loadSDK:async()=>{throw Error('SDK unavailable');}});});
 await expect(page.getByRole('status')).toContainText('SDK unavailable');await expect(page.getByRole('button',{name:'Try again'})).toBeEnabled();
 await page.evaluate(async()=>{const {startGoogleBridge}=await import('/app/forge-test.js');await startGoogleBridge({mode:'emulator',authPort:19099,loadSDK:async()=>({initializeApp:()=>({}),initializeAuth:()=>({}),inMemoryPersistence:{},browserPopupRedirectResolver:{},connectAuthEmulator:()=>{},GoogleAuthProvider:class{},signInWithPopup:async()=>{throw Object.assign(Error('Popup blocked'),{code:'auth/popup-blocked'});},signOut:async()=>{}})});});
 await page.getByRole('button',{name:'Continue with Google',exact:true}).click();await expect(page.getByRole('status')).toContainText('browser blocked the Google window');await expect(page.locator('#google')).toBeEnabled();
 await page.evaluate(async()=>{const {startGoogleBridge}=await import('/app/forge-test.js');void startGoogleBridge({mode:'emulator',authPort:19099,timeout:50,loadSDK:async()=>new Promise(()=>{})});});
 await expect(page.getByRole('status')).toContainText('Sign-in expired');await expect(page.locator('#google')).toBeDisabled();
});

test('a missing bridge module reports the error and keeps native cancellation functional',async({page})=>{
 const server=await fixture();try{await page.route('**/bridge.mjs',route=>route.abort());await page.goto(server.url);await expect(page.getByRole('status')).toContainText('Could not load secure sign-in');const exited=once(server.child,'exit');await page.getByRole('button',{name:'Cancel',exact:true}).click();expect((await exited)[0]).toBe(0);await expect(page.getByRole('status')).toContainText('cancelled');}finally{server.close();}
});

test('the main browser Google button completes popup sign-in and profile setup with a persistent session',async({page})=>{
 await openAuth(page);const pending=page.waitForEvent('popup');await page.getByRole('button',{name:'Continue with Google',exact:true}).click();const popup=await pending;
 await popup.locator('#add-account-button').click();await popup.locator('#email-input').fill('browsergoogle-'+crypto.randomUUID().slice(0,8)+'@example.test');await popup.locator('#display-name-input').fill('Browser Google writer');await popup.locator('#sign-in').click();
 await page.getByLabel('Username',{exact:true}).fill('bg'+crypto.randomUUID().slice(0,8));await page.getByRole('dialog',{name:'ForgeStudios account',exact:true}).getByRole('button',{name:'Complete account setup',exact:true}).click();
 await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Keep local only',exact:true}).click();
 const uid=await page.evaluate(async()=>{const {account}=await import('/app/forge-test.js');return account.user.uid;});
 await page.reload();await expect.poll(()=>page.evaluate(async()=>{const {waitForAccount,account}=await import('/app/forge-test.js');await waitForAccount();return {uid:account.user?.uid,provider:account.user?.providerData[0]?.providerId};})).toEqual({uid,provider:'google.com'});
});
