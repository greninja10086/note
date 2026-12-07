import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  Cloud, FileText, LockKeyhole, LogOut, Plus, Search, ShieldCheck,
  Trash2, X,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

function formatDate(value) {
  if (!value) return '尚未保存';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function ConfigurationNotice() {
  return (
    <main className="setup-screen">
      <div className="setup-card">
        <div className="brand-mark"><LockKeyhole size={22} /></div>
        <p className="eyebrow">CLOUD NOTES · 初始设置</p>
        <h1>连接你的云端笔记</h1>
        <p className="muted">还差一步：配置 Supabase 后端，笔记就能安全地保存在云端。</p>
        <ol className="setup-list">
          <li>在 Supabase 创建一个项目。</li>
          <li>在项目的 SQL Editor 中运行 <code>supabase/schema.sql</code>。</li>
          <li>复制 <code>.env.example</code> 为 <code>.env.local</code>，填入项目 URL 和 anon key。</li>
          <li>运行 <code>npm install</code>，然后 <code>npm run dev</code>。</li>
        </ol>
        <p className="setup-footnote">anon key 可以放在前端；请勿把 service role key 放进前端或提交到仓库。</p>
      </div>
    </main>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const isRegister = mode === 'register';

  async function submit(event) {
    event.preventDefault();
    setMessage('');
    if (password.length < 8) {
      setMessage('密码至少需要 8 位。');
      return;
    }
    setBusy(true);
    const result = isRegister
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (result.error) {
      setMessage(result.error.message);
    } else if (isRegister && !result.data.session) {
      setMessage('注册成功！请先查看邮箱并完成验证，然后回来登录。');
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="brand-mark"><LockKeyhole size={22} /></div>
        <p className="eyebrow">CLOUD NOTES</p>
        <h1>{isRegister ? '创建你的笔记空间' : '欢迎回来'}</h1>
        <p className="muted">使用邮箱和密码访问你的私人云端笔记。</p>
        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="email">邮箱</label>
          <input id="email" type="email" autoComplete="email" required value={email}
            onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
          <label htmlFor="password">密码</label>
          <input id="password" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'}
            required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)}
            placeholder="至少 8 位" />
          {message && <p className="form-message" role="status">{message}</p>}
          <button className="primary-button full-width" type="submit" disabled={busy}>
            {busy ? '请稍候…' : isRegister ? '创建账号' : '登录'}
          </button>
        </form>
        <button className="text-button auth-switch" onClick={() => { setMode(isRegister ? 'login' : 'register'); setMessage(''); }}>
          {isRegister ? '已有账号？登录' : '还没有账号？创建一个'}
        </button>
        <div className="secure-note"><ShieldCheck size={16} /> 每个账号只能访问自己的笔记</div>
      </section>
    </main>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [notes, setNotes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState('');
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const selectedNote = notes.find((note) => note.id === selectedId) ?? null;

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) {
        setSession(data.session);
        setAuthReady(true);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!session) {
      setNotes([]);
      setSelectedId(null);
      return;
    }
    let alive = true;
    setLoadingNotes(true);
    supabase.from('notes').select('id,title,content,created_at,updated_at')
      .order('updated_at', { ascending: false })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setNotice(`读取笔记失败：${error.message}`);
        else {
          setNotes(data ?? []);
          setSelectedId((data ?? [])[0]?.id ?? null);
          setNotice('');
        }
        setLoadingNotes(false);
      });
    return () => { alive = false; };
  }, [session?.user?.id]);

  const filteredNotes = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return notes;
    return notes.filter((note) => `${note.title} ${note.content}`.toLocaleLowerCase().includes(term));
  }, [notes, query]);

  function updateSelected(field, value) {
    setNotes((current) => current.map((note) => note.id === selectedId ? { ...note, [field]: value } : note));
  }

  async function createNote() {
    setNotice('');
    const { data, error } = await supabase.from('notes')
      .insert({ user_id: session.user.id, title: '新笔记', content: '' })
      .select('id,title,content,created_at,updated_at').single();
    if (error) setNotice(`创建失败：${error.message}`);
    else {
      setNotes((current) => [data, ...current]);
      setSelectedId(data.id);
      setQuery('');
    }
  }

  async function saveNote() {
    if (!selectedNote) return;
    setSaving(true);
    setNotice('');
    const { data, error } = await supabase.from('notes')
      .update({ title: selectedNote.title.trim() || '无标题', content: selectedNote.content, updated_at: new Date().toISOString() })
      .eq('id', selectedNote.id)
      .select('id,title,content,created_at,updated_at').single();
    setSaving(false);
    if (error) setNotice(`保存失败：${error.message}`);
    else {
      setNotes((current) => current.map((note) => note.id === data.id ? data : note)
        .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
      setNotice('已同步到云端');
    }
  }

  async function deleteNote() {
    if (!selectedNote || !window.confirm(`确定删除「${selectedNote.title || '无标题'}」吗？此操作无法撤销。`)) return;
    const { error } = await supabase.from('notes').delete().eq('id', selectedNote.id);
    if (error) setNotice(`删除失败：${error.message}`);
    else {
      const remaining = notes.filter((note) => note.id !== selectedNote.id);
      setNotes(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setNotice('笔记已删除');
    }
  }

  if (!supabase) return <ConfigurationNotice />;
  if (!authReady) return <main className="loading-screen">正在连接你的笔记空间…</main>;
  if (!session) return <AuthScreen />;

  return (
    <main className="workspace">
      <aside className="sidebar">
        <div className="sidebar-brand"><span className="brand-mark small"><FileText size={18} /></span><span>云笺</span></div>
        <button className="primary-button new-note" onClick={createNote}><Plus size={17} /> 新建笔记</button>
        <div className="search-box"><Search size={16} /><input aria-label="搜索笔记" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索笔记…" /></div>
        <div className="note-list-heading">你的笔记 <span>{filteredNotes.length}</span></div>
        <div className="note-list">
          {loadingNotes ? <p className="empty-list">正在加载…</p> : filteredNotes.length === 0
            ? <p className="empty-list">{query ? '没有匹配的笔记' : '还没有笔记，创建第一篇吧。'}</p>
            : filteredNotes.map((note) => (
              <button key={note.id} className={`note-row ${note.id === selectedId ? 'active' : ''}`} onClick={() => { setSelectedId(note.id); setNotice(''); }}>
                <span className="note-row-title">{note.title || '无标题'}</span>
                <span className="note-row-preview">{note.content || '空白笔记'}</span>
                <span className="note-row-date">{formatDate(note.updated_at)}</span>
              </button>
            ))}
        </div>
        <div className="sidebar-footer"><div className="account-line"><span className="avatar">{session.user.email?.[0]?.toUpperCase() ?? 'U'}</span><span className="account-email">{session.user.email}</span></div>
          <button className="icon-button logout-button" aria-label="退出登录" title="退出登录" onClick={() => supabase.auth.signOut()}><LogOut size={17} /></button>
        </div>
      </aside>

      <section className="editor-area">
        <header className="topbar"><div className="sync-status"><Cloud size={16} /> <span>{notice || (saving ? '正在保存…' : '笔记保存在云端')}</span></div>
          {selectedNote && <div className="editor-actions"><span className="updated-label">更新于 {formatDate(selectedNote.updated_at)}</span>
            <button className="icon-button delete-button" aria-label="删除笔记" title="删除笔记" onClick={deleteNote}><Trash2 size={17} /></button>
            <button className="primary-button save-button" onClick={saveNote} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
          </div>}
        </header>
        {selectedNote ? <article className="editor" key={selectedNote.id}>
          <input className="title-input" aria-label="笔记标题" value={selectedNote.title} onChange={(event) => updateSelected('title', event.target.value)} placeholder="无标题" />
          <div className="editor-meta">最后更新于 {formatDate(selectedNote.updated_at)}</div>
          <textarea className="content-input" aria-label="笔记内容" value={selectedNote.content} onChange={(event) => updateSelected('content', event.target.value)} placeholder="从这里开始记录…" />
        </article> : <div className="welcome-state"><div className="welcome-icon"><FileText size={27} /></div><h2>{query ? '没有找到笔记' : '让想法有处安放'}</h2><p>{query ? '试试其他关键词。' : '选择一篇笔记，或创建一篇新的笔记。'}</p>{!query && <button className="primary-button" onClick={createNote}><Plus size={17} /> 新建笔记</button>}</div>}
        <div className="mobile-close"><button className="icon-button" onClick={() => supabase.auth.signOut()} aria-label="退出登录"><X size={18} /></button></div>
      </section>
    </main>
  );
}
