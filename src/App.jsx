import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, FileText, LockKeyhole, LogOut, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';

const LEGACY_KEY = 'cloud-notes-static-v1';

async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `请求失败 (${response.status})`);
  }
  return response.status === 204 ? null : response.json();
}
function formatDate(value) {
  if (!value) return '尚未保存';
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function PasswordScreen({ onUnlock }) {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { await api('/api/session', { method: 'POST', body: JSON.stringify({ password }) }); onUnlock(); }
    catch (error) { setMessage(error.message); setPassword(''); }
    finally { setBusy(false); }
  }
  return <main className="auth-screen"><section className="auth-card">
    <div className="brand-mark"><LockKeyhole size={22} /></div><p className="eyebrow">CLOUD NOTES</p>
    <h1>欢迎来到云笺</h1><p className="muted">输入访问密码，打开你的云端笔记。笔记会自动保存并在设备间同步。</p>
    <form className="auth-form" onSubmit={submit}><label htmlFor="access-password">访问密码</label>
      <input id="access-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="输入访问密码" />
      {message && <p className="form-message" role="alert">{message}</p>}
      <button className="primary-button full-width" type="submit" disabled={busy}>{busy ? '正在验证…' : '进入笔记'}</button>
    </form>
    <div className="secure-note"><ShieldCheck size={16} /> 使用统一访问密码，无需注册账号</div>
  </section></main>;
}

export default function App() {
  const [unlocked, setUnlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [notes, setNotes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const selectedRef = useRef(null);
  const dirtyRef = useRef(false);
  const saveTimer = useRef(null);
  const selectedNote = notes.find((note) => note.id === selectedId) ?? null;
  selectedRef.current = selectedId;
  dirtyRef.current = dirty;

  const refreshNotes = useCallback(async (allowImport = false) => {
    const remote = await api('/api/notes');
    if (allowImport && remote.length === 0) {
      try {
        const local = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
        if (Array.isArray(local) && local.length) {
          await api('/api/notes/import-local', { method: 'POST', body: JSON.stringify({ notes: local }) });
          localStorage.removeItem(LEGACY_KEY);
          setNotice('原设备上的笔记已导入云端');
          return refreshNotes(false);
        }
      } catch (error) { setNotice(`读取旧笔记失败：${error.message}`); }
    }
    setNotes((current) => {
      if (dirtyRef.current) {
        const selected = current.find((note) => note.id === selectedRef.current);
        return selected ? remote.map((note) => note.id === selected.id ? selected : note) : remote;
      }
      return remote;
    });
    setSelectedId((current) => current && remote.some((note) => note.id === current) ? current : remote[0]?.id ?? null);
    return remote;
  }, []);

  useEffect(() => {
    let alive = true;
    api('/api/session').then((result) => { if (alive) { setUnlocked(result.unlocked); setReady(true); } })
      .catch((error) => { if (alive) { setNotice(`无法连接服务器：${error.message}`); setReady(true); } });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!unlocked) return undefined;
    let alive = true;
    refreshNotes(true).catch((error) => setNotice(`读取笔记失败：${error.message}`)).finally(() => { if (alive) setReady(true); });
    const timer = window.setInterval(() => {
      if (!dirtyRef.current) refreshNotes(false).catch((error) => setNotice(`同步失败：${error.message}`));
    }, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [unlocked, refreshNotes]);

  const filteredNotes = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return term ? notes.filter((note) => `${note.title} ${note.content}`.toLocaleLowerCase().includes(term)) : notes;
  }, [notes, query]);

  function updateSelected(field, value) {
    setNotes((current) => current.map((note) => note.id === selectedId ? { ...note, [field]: value } : note));
    setDirty(true); setNotice('正在保存…');
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveSelected(), 650);
  }
  async function saveSelected() {
    const note = notes.find((item) => item.id === selectedRef.current);
    if (!note) return;
    setBusy(true);
    try {
      const saved = await api(`/api/notes/${encodeURIComponent(note.id)}`, { method: 'PUT', body: JSON.stringify({ title: note.title, content: note.content }) });
      setNotes((current) => current.map((item) => item.id === saved.id ? saved : item).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
      setDirty(false); setNotice('已保存并同步到云端');
    } catch (error) { setNotice(`保存失败：${error.message}`); }
    finally { setBusy(false); }
  }
  async function createNote() {
    try {
      const note = await api('/api/notes', { method: 'POST', body: '{}' });
      setNotes((current) => [note, ...current]); setSelectedId(note.id); setQuery(''); setDirty(false); setNotice('');
    } catch (error) { setNotice(`创建失败：${error.message}`); }
  }
  async function deleteNote() {
    if (!selectedNote || !window.confirm(`确定删除「${selectedNote.title || '无标题'}」吗？此操作无法撤销。`)) return;
    try {
      await api(`/api/notes/${encodeURIComponent(selectedNote.id)}`, { method: 'DELETE' });
      const remaining = notes.filter((note) => note.id !== selectedNote.id);
      setNotes(remaining); setSelectedId(remaining[0]?.id ?? null); setDirty(false); setNotice('笔记已删除');
    } catch (error) { setNotice(`删除失败：${error.message}`); }
  }
  async function logout() {
    window.clearTimeout(saveTimer.current);
    if (dirty) await saveSelected();
    try { await api('/api/session', { method: 'DELETE' }); } catch { /* 仍回到密码页 */ }
    setUnlocked(false); setNotes([]); setSelectedId(null); setDirty(false); setNotice('');
  }

  if (!ready) return <main className="loading-screen">正在连接你的云端笔记…</main>;
  if (!unlocked) return <PasswordScreen onUnlock={() => { setReady(false); setUnlocked(true); }} />;
  return <main className="workspace">
    <aside className="sidebar">
      <div className="sidebar-brand"><span className="brand-mark small"><FileText size={18} /></span><span>云笺</span></div>
      <button className="primary-button new-note" onClick={createNote}><Plus size={17} /> 新建笔记</button>
      <div className="search-box"><Search size={16} /><input aria-label="搜索笔记" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索笔记…" /></div>
      <div className="note-list-heading">你的笔记 <span>{filteredNotes.length}</span></div>
      <div className="note-list">{filteredNotes.length ? filteredNotes.map((note) => <button key={note.id} className={`note-row ${note.id === selectedId ? 'active' : ''}`} onClick={() => { if (dirty) saveSelected(); setSelectedId(note.id); setDirty(false); setNotice(''); }}>
        <span className="note-row-title">{note.title || '无标题'}</span><span className="note-row-preview">{note.content || '空白笔记'}</span><span className="note-row-date">{formatDate(note.updated_at)}</span>
      </button>) : <p className="empty-list">{query ? '没有匹配的笔记' : '还没有笔记，创建第一篇吧。'}</p>}</div>
      <div className="sidebar-footer"><div className="account-line"><span className="avatar"><Cloud size={15} /></span><span className="account-email">云端已连接</span></div><button className="icon-button" aria-label="退出" title="退出到密码页" onClick={logout}><LogOut size={17} /></button></div>
    </aside>
    <section className="editor-area">
      <header className="topbar"><div className="sync-status"><Cloud size={16} /><span>{busy ? '正在保存…' : notice || '每 5 秒与其他设备同步'}</span></div>
        {selectedNote && <div className="editor-actions"><span className="updated-label">更新于 {formatDate(selectedNote.updated_at)}</span><button className="icon-button delete-button" aria-label="删除笔记" title="删除笔记" onClick={deleteNote}><Trash2 size={17} /></button><button className="primary-button save-button" onClick={saveSelected} disabled={busy}>{busy ? '保存中…' : '保存'}</button></div>}
      </header>
      {selectedNote ? <article className="editor" key={selectedNote.id}><input className="title-input" aria-label="笔记标题" value={selectedNote.title} onChange={(event) => updateSelected('title', event.target.value)} placeholder="无标题" /><div className="editor-meta">最后更新于 {formatDate(selectedNote.updated_at)}</div><textarea className="content-input" aria-label="笔记内容" value={selectedNote.content} onChange={(event) => updateSelected('content', event.target.value)} placeholder="从这里开始记录…" /></article> : <div className="welcome-state"><div className="welcome-icon"><FileText size={27} /></div><h2>{query ? '没有找到笔记' : '让想法有处安放'}</h2><p>{query ? '试试其他关键词。' : '创建一篇笔记，它会自动保存到云端。'}</p><button className="primary-button" onClick={createNote}><Plus size={17} /> 新建笔记</button></div>}
    </section>
  </main>;
}
