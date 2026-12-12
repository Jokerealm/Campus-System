import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { Check, Copy, KeyRound, LogOut, PencilLine, Plus, Search, UserRound, X } from "lucide-react";
import { accountRequest, currentAccount, signIn, signOut } from "./account-session";
import "./campus-accounts.css";

const labels = {class:"班级", teacher:"教师", student:"学生", parent:"家长"};
type Role = keyof typeof labels;
type Person = {role: Role; name: string; id: string; targets: string[]; issued: boolean; active: boolean};
export type RosterData = {name: string; private: boolean; members: Person[]};

function Modal({title, close, children, busy}: {title: string; close: () => void; children: ReactNode; busy?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="ca-modal" ref={ref} aria-label={title}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className="ca-bar"><h2>{title}</h2>
      <button className="ca-close" aria-label="关闭" type="button" disabled={busy} onClick={close}><X size={19}/></button>
    </div>
    {children}
  </dialog>;
}

function Secret({code}: {code: string}) {
  const ref = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(code); setNotice("已复制"); }
    catch { ref.current?.select(); setNotice("已选中，请手动复制"); }
  }
  return <div className="ca-secret">
    <div className="ca-bar"><input aria-label="新登录码" ref={ref} value={code} readOnly onFocus={e => e.target.select()}/>
      <button type="button" onClick={copy}>{notice === "已复制" ? <Check size={16}/> : <Copy size={16}/>}复制</button></div>
    <p role="status">{notice && notice + "。"}登录码仅显示一次，请妥善保存，仅交给账号本人。</p>
  </div>;
}

function problem(error: unknown) {
  return error instanceof TypeError ? "暂时无法连接校园服务。" : (error as Error).message;
}

export function AccountMenu({children}: {children?: ReactNode}) {
  const account = currentAccount();
  const [open, setOpen] = useState(false);
  const [create, setCreate] = useState(false);
  const [secret, setSecret] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function reset() { setValue(""); setSecret(""); setError(""); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      if (create && !secret) {
        const result = await accountRequest<{code: string}>("/accounts/schools", undefined, {name:value.trim()});
        setSecret(result.code);
      } else await signIn(secret || value.trim(), !!secret);
    } catch (err) { setError(problem(err)); }
    finally { setBusy(false); }
  }
  return <div className="identity-switcher">
    <button type="button" className="ca-login" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <UserRound size={16}/><strong>{account?.display_name || "登录"}</strong>
    </button>
    {open && <Modal busy={busy} close={() => {setOpen(false); reset(); setCreate(false);}}
      title={account ? account.display_name : secret ? "校长登录码" : create ? "创建学校" : "账号登录"}>
      {account ? <div className="ca-bar">
        <span>{account.actor_role === "school" ? "校方" : labels[account.actor_role]}账号</span>
        <button onClick={signOut}><LogOut size={16}/>退出登录</button>
      </div> : <>
        <form className="ca-form" onSubmit={submit}>
          {secret ? <Secret code={secret}/> : <label>{create ? "学校名称" : "登录码"}
            <input key={String(create)} type={create ? "text" : "password"} value={value} required
              placeholder={create ? "请输入学校全称" : "粘贴校方发放的登录码"} autoComplete="off"
              maxLength={create ? 60 : 128} onChange={e => setValue(e.target.value)}/></label>}
          {error && <div role="alert">{error}</div>}
          <div className="ca-actions">
            {!secret && <button type="button" disabled={busy} onClick={() => {setCreate(!create); reset();}}>
              {create ? "已有登录码" : "创建学校"}</button>}
            <button className="primary" disabled={busy || !value.trim()}>{secret ? "进入学校" : create ? "创建并生成登录码" : "登录"}</button>
          </div>
        </form>
        {!create && children}
      </>}
    </Modal>}
  </div>;
}

function nameOf(member: Person, members: Person[]) {
  if (member.role === "class") return member.name;
  const group = member.role === "student" && members.find(g => g.role === "class" && member.targets.includes(g.id));
  return [member.name, group && group.name, member.id.slice(-6)].filter(Boolean).join(" · ");
}

function MemberEditor({person, members, busy, save}: {
  person: Person; members: Person[]; busy: boolean; save: (item: Person) => void;
}) {
  const [draft, set] = useState(person);
  const {role, targets, name, active} = draft;
  const [search, searchFor] = useState("");
  const students = role === "parent";
  const choices = members.filter(m => m.role === (students ? "student" : "class") && m.active);
  const matched = choices.filter(m => nameOf(m, members).includes(search.trim()));
  function update(ids: string[]) { set({...draft, targets:ids}); }
  return <form className="ca-form" onSubmit={e => {e.preventDefault(); save(draft);}}>
    <label>{role === "class" ? "班级名称" : "姓名"}<input required maxLength={60} value={name}
      onChange={e => set({...draft, name:e.target.value})}/></label>
    {role === "student" && <label>所在班级<select value={targets[0] || ""} onChange={e => update(e.target.value ? [e.target.value] : [])}>
      <option value="">未分班</option>{choices.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
    {(role === "teacher" || students) && <fieldset>
      <legend>{students ? "关联孩子" : "任教班级"} · 已选 {targets.length}</legend>
      {choices.length > 6 && <input placeholder={students ? "搜索姓名、班级或编号" : "搜索班级"} aria-label="搜索绑定对象"
        value={search} onChange={e => searchFor(e.target.value)}/>}
      <div className="ca-choices">
        {matched.map(m => <label key={m.id}><input type="checkbox" checked={targets.includes(m.id)}
          onChange={e => update(e.target.checked ? [...targets,m.id] : targets.filter(id => id !== m.id))}/>{nameOf(m, members)}</label>)}
        {!matched.length && <small>{search ? "没有匹配项" : students ? "请先添加学生" : "请先创建班级"}</small>}
      </div>
      {!!targets.length && <button type="button" onClick={() => update([])}>清空选择</button>}
    </fieldset>}
    <div className="ca-actions">
      {draft.id && <label className="ca-active"><input type="checkbox" checked={active} onChange={e => set({...draft,active:e.target.checked})}/>启用{role === "class" ? "班级" : "账号"}</label>}
      <button className="primary" disabled={busy || !name.trim()}>{!draft.id && role !== "class" ? "创建并生成登录码" : "保存"}</button>
    </div>
  </form>;
}

export function Roster({data, headers, reload}: {data: RosterData; headers: Headers; reload: () => void}) {
  const {members} = data;
  const [role, choose] = useState<Role>("class");
  const [search, filter] = useState("");
  const [draft, edit] = useState<Person | null>(null);
  const [reset, setReset] = useState(false);
  const [code, showCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const group = (r: Role) => members.filter(m => m.role === r);
  const list = group(role).filter(m => (m.name + m.id).includes(search.trim()));
  function links(member: Person) {
    if (role === "class") {
      const count = (r: Role) => group(r).filter(m => m.active && m.targets.includes(member.id)).length;
      return count("teacher") + " 位教师 · " + count("student") + " 名学生";
    }
    const names = group(role === "parent" ? "student" : "class").filter(m => member.targets.includes(m.id))
      .map(m => m.name + (m.active ? "" : "（停用）"));
    return names.join("、") || "尚未绑定";
  }
  function close() {
    if (code) reload();
    edit(null); setReset(false); showCode(""); setError("");
  }
  async function save(item: Person) {
    setBusy(true); setError("");
    const url = "/school/members" + (item.id ? "/" + encodeURIComponent(item.id) : "") + (reset ? "/reset" : "");
    try {
      const {name, role, active, targets} = item;
      const result = await accountRequest<{code: string | null}>(url, headers, reset ? {} : {name,role,active,targets},
        item.id && !reset ? "PUT" : "POST");
      filter("");
      if (result.code) {showCode(result.code); edit(item);}
      else {close(); reload();}
    } catch (err) { setError(problem(err)); }
    finally { setBusy(false); }
  }
  return <section className="ca-panel">
    <div className="ca-bar"><h2>{data.name}</h2><button className="primary" onClick={() =>
      edit({role, name:"", id:"", active:true, targets:[], issued:false})}><Plus size={17}/>新增{labels[role]}</button></div>
    {!data.private && headers.get("Authorization") == null && <p className="ca-warning">演示空间对外开放。录入真实信息前，请从「登录」创建独立学校。</p>}
    <div className="ca-toolbar">
      <div className="ca-tabs">{(Object.keys(labels) as Role[]).map(r =>
        <button key={r} aria-pressed={r===role} onClick={() => { choose(r); filter(""); }}>
          {labels[r]} <small>{group(r).length}</small></button>)}</div>
      <label className="ca-search"><Search size={16}/><input type="search" aria-label="搜索账号或班级" placeholder="搜索名称或编号" value={search} onChange={e => filter(e.target.value)}/></label>
    </div>
    {!list.length && <p className="ca-empty">{search ? "没有匹配项" : "尚未添加" + labels[role]}</p>}
    {list.map(m => <div className="ca-row" key={m.id}>
      <div><b>{m.name}</b>{!m.active && <em>已停用</em>}{role !== "class" && <small>{m.id}</small>}</div>
      <span>{links(m)}</span>
      <div className="ca-ops">{m.issued && m.active && <button onClick={() => {setReset(true); edit(m);}}><KeyRound size={15}/>重置登录码</button>}
        <button onClick={() => edit({...m,targets:m.targets.filter(id => members.some(t => t.id===id && t.active))})}><PencilLine size={15}/>编辑</button></div>
    </div>)}
    {draft && <Modal close={close} busy={busy} title={code ? draft.name + "的登录码" : reset ? "重置登录码" : (draft.id ? "编辑" : "新增") + labels[role]}>
      {code ? <><Secret code={code}/><div className="ca-actions"><button className="primary" onClick={close}>完成</button></div></>
        : reset ? <><p>重置后，{draft.name} 的原登录码会立即失效。</p><div className="ca-actions">
          <button disabled={busy} onClick={close}>取消</button><button disabled={busy} className="primary" onClick={() => save(draft)}>确认重置</button></div></>
        : <MemberEditor person={draft} members={members} busy={busy} save={save}/>}
      {error && <div role="alert">{error}</div>}
    </Modal>}
  </section>;
}
