import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

/* 1) Replace the values below with your Firebase web app configuration. */
const firebaseConfig = {
  apiKey: "AIzaSyAWUs4XEEqZ56TTk_zLSd5Kn0SD7VNVP0M",
  authDomain: "mynote-f2f0c.firebaseapp.com",
  projectId: "mynote-f2f0c",
  storageBucket: "mynote-f2f0c.firebasestorage.app",
  messagingSenderId: "181232573201",
  appId: "1:181232573201:web:193ce23b223a74b216cab0"
};

const configured = !firebaseConfig.apiKey.startsWith("PASTE_");
const $ = id => document.getElementById(id);
const authView=$("authView"), appView=$("appView");
let auth, db, currentUser=null, notes=[], folders=[], selectedId=null, filter="all", selectedFolder=null, saveTimer=null, unsubscribeNotes=null, unsubscribeFolders=null, selectedNotes=[];

function authMessage(msg){$("authMessage").textContent=msg}
function setSync(msg, good=true){$("syncStatus").textContent=(good?"● ":"● ")+msg;$("syncStatus").style.color=good?"#8ecca8":"#ff9999"}
function showEditor(show){$("editor").classList.toggle("hidden",!show);$("editorEmpty").classList.toggle("hidden",show)}
function localKey(type){return `mynote_${currentUser?.uid||"local"}_${type}`}
function cache(){if(currentUser){localStorage.setItem(localKey("notes"),JSON.stringify(notes));localStorage.setItem(localKey("folders"),JSON.stringify(folders))}}
function formatDate(ts){const d=ts?.toDate?ts.toDate():new Date(ts||Date.now());return d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})}
function safeText(s){return (s||"").replace(/\s+/g," ").trim()}
function visibleNotes(){let list=[...notes];if(filter==="starred")list=list.filter(n=>n.starred);if(selectedFolder)list=list.filter(n=>n.folderId===selectedFolder);const term=$("searchInput").value.toLowerCase();if(term)list=list.filter(n=>(n.title+" "+n.body).toLowerCase().includes(term));return list.sort((a,b)=>(b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0))}
function renderNotes(){
  const list=visibleNotes();
  $("notesList").innerHTML="";
  $("emptyList").classList.toggle("hidden",list.length>0);
  $("noteCount").textContent=`${list.length} ${list.length===1?"note":"notes"}`;

  if(selectedNotes.length>0){
    const bar=document.createElement("div");
    bar.style.padding="10px";

    const move=document.createElement("button");
    move.textContent=`Move ${selectedNotes.length} selected notes`;
    move.onclick=async()=>{
      const choices=["No folder",...folders.map(f=>f.name)];
      const choice=prompt("Move to:\n"+choices.map((x,i)=>`${i} = ${x}`).join("\n"));
      if(choice===null)return;

      const index=Number(choice);
      if(!Number.isInteger(index)||index<0||index>=choices.length){
        alert("Invalid choice");
        return;
      }

      const folderId=index===0?"":folders[index-1].id;

      for(const id of selectedNotes){
        await updateDoc(doc(db,"users",auth.currentUser.uid,"notes",id),{folderId});
      }

      selectedNotes=[];
      renderNotes();
    };

    bar.append(move);
    $("notesList").append(bar);
  }

  for(const n of list){
    const el=document.createElement("div");
    el.className="note-card"+(n.id===selectedId?" active":"");

    const check=document.createElement("input");
    check.type="checkbox";
    check.checked=selectedNotes.includes(n.id);
    check.onchange=()=>{
      if(check.checked){
        if(!selectedNotes.includes(n.id))selectedNotes.push(n.id);
      }else{
        selectedNotes=selectedNotes.filter(id=>id!==n.id);
      }
      renderNotes();
    };
    check.onclick=e=>e.stopPropagation();

    el.innerHTML=`<div class="note-card-title"></div><div class="note-card-preview"></div><div class="note-card-date">${formatDate(n.updatedAt)}</div>`;
    el.prepend(check);
    el.querySelector(".note-card-title").textContent=n.title||"Untitled";
    el.querySelector(".note-card-preview").textContent=safeText(n.body)||"No additional text";
    el.onclick=()=>selectNote(n.id);
    $("notesList").append(el);
  }

  $("listTitle").textContent=selectedFolder?(folders.find(f=>f.id===selectedFolder)?.name||"Folder"):(filter==="starred"?"Starred":"All notes");
}
function renderFolders(){
  $("folderList").innerHTML="";
  $("moveFolder").innerHTML='<option value="">No folder</option>';

  for(const f of folders){
    const row=document.createElement("div");
    row.className="folder-row"+(selectedFolder===f.id?" active":"");

    const icon=document.createElement("span");
    icon.textContent="▰";

    const label=document.createElement("span");
    label.textContent=f.name;

    const menu=document.createElement("button");
    menu.type="button";
    menu.textContent="⋮";
    menu.title="Folder options";
    menu.onclick=e=>{
      e.stopPropagation();
      handleFolderAction(f.id);
    };

    row.append(icon,label,menu);

    row.onclick=()=>{
      selectedFolder=f.id;
      filter="all";
      document.querySelectorAll(".nav-item").forEach(x=>x.classList.remove("active"));
      renderFolders();
      renderNotes();
    };

    $("folderList").append(row);

    const opt=document.createElement("option");
    opt.value=f.id;
    opt.textContent=f.name;
    $("moveFolder").append(opt);
  }
}
function selectNote(id){selectedId=id;const n=notes.find(x=>x.id===id);if(!n)return;$("noteTitle").value=n.title||"";$("noteBody").value=n.body||"";$("moveFolder").value=n.folderId||"";$("starBtn").textContent=n.starred?"★":"☆";showEditor(true);renderNotes();if(innerWidth<=800)appView.classList.add("mobile-editor")}
function clearEditor(){selectedId=null;$("noteTitle").value="";$("noteBody").value="";$("starBtn").textContent="☆";showEditor(false);renderNotes()}
async function createNote(){if(!currentUser)return;const ref=await addDoc(collection(db,"users",currentUser.uid,"notes"),{title:"",body:"",folderId:"",starred:false,updatedAt:new Date()});const n={id:ref.id,title:"",body:"",folderId:"",starred:false,updatedAt:new Date()};notes.unshift(n);selectNote(ref.id);$("noteTitle").focus()}
function queueSave(){if(!selectedId||!currentUser)return;$("saveStatus").textContent="Saving…";clearTimeout(saveTimer);saveTimer=setTimeout(async()=>{const n=notes.find(x=>x.id===selectedId);if(!n)return;n.title=$("noteTitle").value;n.body=$("noteBody").value;n.folderId=$("moveFolder").value;n.updatedAt=new Date();cache();renderNotes();try{await setDoc(doc(db,"users",currentUser.uid,"notes",selectedId),{title:n.title,body:n.body,folderId:n.folderId,starred:n.starred,updatedAt:new Date()},{merge:true});$("saveStatus").textContent="Saved"}catch(e){$("saveStatus").textContent="Saved on this device";setSync("Offline — changes queued",false)}},550)}
async function addFolder(){const name=prompt("Folder name:");if(!name?.trim())return;const ref=await addDoc(collection(db,"users",currentUser.uid,"folders"),{name:name.trim(),createdAt:new Date()});folders.push({id:ref.id,name:name.trim()});renderFolders();cache()}
async function handleFolderAction(folderId){
  const action = prompt("Folder options:\n1 = Rename\n2 = Delete");

  if(action === "1"){
    const folder = folders.find(f => f.id === folderId);
    if(!folder) return;

    const newName = prompt("New folder name:", folder.name);
    if(!newName || !newName.trim()) return;

    await updateDoc(doc(db,"users",auth.currentUser.uid,"folders",folderId),{
      name:newName.trim()
    });

  } else if(action === "2"){
    const confirmDelete = confirm(
      "Delete this folder? Notes inside will be moved to No folder."
    );

    if(!confirmDelete) return;

    const affectedNotes = notes.filter(n => n.folderId === folderId);

    for(const note of affectedNotes){
      await updateDoc(doc(db,"users",auth.currentUser.uid,"notes",note.id),{
        folderId:""
      });
    }

    await deleteDoc(doc(db,"users",auth.currentUser.uid,"folders",folderId));

    if(selectedFolder === folderId) selectedFolder = null;
  }
}
async function deleteCurrent(){if(!selectedId||!confirm("Delete this note?"))return;const id=selectedId;await deleteDoc(doc(db,"users",currentUser.uid,"notes",id));notes=notes.filter(n=>n.id!==id);clearEditor();cache()}
async function toggleStar(){const n=notes.find(x=>x.id===selectedId);if(!n)return;n.starred=!n.starred;$("starBtn").textContent=n.starred?"★":"☆";queueSave()}
function startData(){
  if(unsubscribeNotes)unsubscribeNotes();if(unsubscribeFolders)unsubscribeFolders();
  notes=JSON.parse(localStorage.getItem(localKey("notes"))||"[]");folders=JSON.parse(localStorage.getItem(localKey("folders"))||"[]");renderFolders();renderNotes();setSync("Connecting…");
  unsubscribeNotes=onSnapshot(query(collection(db,"users",currentUser.uid,"notes"),orderBy("updatedAt","desc")),snap=>{notes=snap.docs.map(d=>({id:d.id,...d.data()}));cache();if(selectedId){const n=notes.find(x=>x.id===selectedId);if(n){$("noteTitle").value=n.title||"";$("noteBody").value=n.body||"";$("moveFolder").value=n.folderId||"";$("starBtn").textContent=n.starred?"★":"☆"}}renderNotes();setSync("Synced")},err=>setSync("Sync error",false));
  unsubscribeFolders=onSnapshot(collection(db,"users",currentUser.uid,"folders"),snap=>{folders=snap.docs.map(d=>({id:d.id,...d.data()}));cache();renderFolders()},err=>console.warn(err));
}
if(!configured){authMessage("First connect Firebase: follow the SETUP.txt instructions, then add your config in app.js.");$("loginBtn").disabled=true;$("signupBtn").disabled=true}
else{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);
  onAuthStateChanged(auth,user=>{currentUser=user;if(user){authView.classList.add("hidden");appView.classList.remove("hidden");startData()}else{appView.classList.add("hidden");authView.classList.remove("hidden");if(unsubscribeNotes)unsubscribeNotes();if(unsubscribeFolders)unsubscribeFolders();clearEditor()}});
  $("loginBtn").onclick=async()=>{try{await signInWithEmailAndPassword(auth,$("email").value,$("password").value);authMessage("")}catch(e){authMessage(e.message)}};
  $("signupBtn").onclick=async()=>{try{await createUserWithEmailAndPassword(auth,$("email").value,$("password").value);authMessage("")}catch(e){authMessage(e.message)}};
  $("logoutBtn").onclick=()=>signOut(auth);
}
$("newNoteBtn").onclick=createNote;$("addFolderBtn").onclick=addFolder;$("noteTitle").oninput=queueSave;$("noteBody").oninput=queueSave;$("moveFolder").onchange=queueSave;$("starBtn").onclick=toggleStar;$("deleteBtn").onclick=deleteCurrent;$("searchInput").oninput=renderNotes;
document.querySelectorAll(".nav-item").forEach(btn=>btn.onclick=()=>{filter=btn.dataset.filter;selectedFolder=null;document.querySelectorAll(".nav-item").forEach(x=>x.classList.toggle("active",x===btn));renderFolders();renderNotes()});
window.addEventListener("online",()=>setSync("Online"));window.addEventListener("offline",()=>setSync("Offline",false));
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(console.warn));
