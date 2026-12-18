import { useState, type FormEvent } from 'react';
import { useAuth } from '../../app/auth';
import { api, errorMessage } from '../../services/api';
import { Feedback, PageHeader } from '../../components/ui';
import type { User } from '../../types';

type Msg = { type: 'success' | 'danger'; text: string } | null;
const LINE_USER_ID = /^U[0-9a-f]{32}$/; // same rule as the API

export default function ProfilePage() {
  const { user, setUser, logout } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [lineUserId, setLineUserId] = useState(user?.lineUserId ?? '');
  const [nameMsg, setNameMsg] = useState<Msg>(null);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<'name' | 'pw' | null>(null);

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    if (lineUserId && !LINE_USER_ID.test(lineUserId)) {
      return setNameMsg({ type: 'danger', text: 'LINE User ID ต้องขึ้นต้นด้วย U ตามด้วยตัวเลขหรือตัวอักษร a–f อีก 32 ตัว (ไม่ใช่ LINE ID ที่ใช้เพิ่มเพื่อน)' });
    }
    setBusy('name');
    try {
      setUser((await api.put<{ user: User }>('/auth/me', { name, lineUserId })).user);
      setNameMsg({ type: 'success', text: 'บันทึกแล้ว' });
    } catch (err) {
      setNameMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.newPassword !== pw.confirm) return setPwMsg({ type: 'danger', text: 'รหัสผ่านใหม่ไม่ตรงกัน' });
    setBusy('pw');
    try {
      await api.post('/auth/change-password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
      setPwMsg({ type: 'success', text: 'เปลี่ยนรหัสผ่านแล้ว อุปกรณ์อื่นจะถูกออกจากระบบ' });
    } catch (err) {
      setPwMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="โปรไฟล์ผู้ใช้" />
      <div className="row g-3">
        <div className="col-lg-6">
          <form className="card card-body" onSubmit={saveName}>
            <h2 className="h6">ข้อมูลผู้ใช้</h2>
            <Feedback msg={nameMsg} />
            <div className="mb-2 small text-secondary">อีเมล: {user?.email} · สิทธิ์: {user?.role === 'ADMIN' ? 'ผู้ดูแลระบบ' : 'ผู้ใช้'}</div>
            <label className="form-label" htmlFor="pname">ชื่อ</label>
            <input id="pname" className="form-control mb-3" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            <label className="form-label" htmlFor="pline">LINE User ID (แจ้งเตือนทาง LINE)</label>
            <input id="pline" className="form-control font-monospace" value={lineUserId} maxLength={33} placeholder="ขึ้นต้นด้วย U ยาว 33 ตัว" autoComplete="off" aria-describedby="pline-help" onChange={(e) => setLineUserId(e.target.value.trim())} />
            <div id="pline-help" className="form-text mb-3">
              ดูได้ที่ LINE Developers → channel ของระบบ → Basic settings → "Your user ID" และต้องเพิ่ม LINE OA ของระบบเป็นเพื่อนก่อน เว้นว่างไว้ = ไม่แจ้งเตือน
            </div>
            <button className="btn btn-primary" disabled={busy !== null || !name.trim()}>บันทึก</button>
          </form>
        </div>
        <div className="col-lg-6">
          <form className="card card-body" onSubmit={changePassword}>
            <h2 className="h6">เปลี่ยนรหัสผ่าน</h2>
            <Feedback msg={pwMsg} />
            {(['currentPassword', 'newPassword', 'confirm'] as const).map((k) => (
              <div className="mb-2" key={k}>
                <label className="form-label" htmlFor={k}>{{ currentPassword: 'รหัสผ่านปัจจุบัน', newPassword: 'รหัสผ่านใหม่ (≥ 8 ตัว)', confirm: 'ยืนยันรหัสผ่านใหม่' }[k]}</label>
                <input id={k} type="password" className="form-control" autoComplete={k === 'currentPassword' ? 'current-password' : 'new-password'} value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} />
              </div>
            ))}
            <button className="btn btn-primary mt-2" disabled={busy !== null || pw.newPassword.length < 8 || !pw.currentPassword}>เปลี่ยนรหัสผ่าน</button>
          </form>
        </div>
      </div>
      <button className="btn btn-outline-danger mt-3" onClick={logout}><i className="bi bi-box-arrow-right me-2" />ออกจากระบบ</button>
    </>
  );
}
