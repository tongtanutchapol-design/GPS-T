import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/auth';
import { api, errorMessage } from '../../services/api';
import { Feedback } from '../../components/ui';

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3">
      <div className="card w-100" style={{ maxWidth: 420 }}>
        <div className="card-body p-4">
          <div className="text-center mb-4">
            <img src="/icons/favicon.svg" width={56} height={56} alt="" className="mb-2" />
            <h1 className="h4 mb-1">Mileage Tracker</h1>
            <div className="text-secondary">{title}</div>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function useRegistration() {
  const [open, setOpen] = useState<{ open: boolean; firstUser: boolean } | null>(null);
  useEffect(() => {
    api.get<{ open: boolean; firstUser: boolean }>('/auth/registration').then(setOpen, () => setOpen(null));
  }, []);
  return open;
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const reg = useRegistration();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="เข้าสู่ระบบ">
      <form onSubmit={submit} noValidate>
        <Feedback msg={error ? { type: 'danger', text: error } : null} />
        <div className="mb-3">
          <label className="form-label" htmlFor="email">อีเมล</label>
          <input id="email" type="email" className="form-control" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="mb-3">
          <label className="form-label" htmlFor="password">รหัสผ่าน</label>
          <input id="password" type="password" className="form-control" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn btn-primary w-100" disabled={busy || !email || !password}>
          {busy && <span className="spinner-border spinner-border-sm me-2" />}เข้าสู่ระบบ
        </button>
      </form>
      {reg?.open && (
        <div className="text-center mt-3">
          {reg.firstUser ? 'ยังไม่มีผู้ใช้ในระบบ — ' : 'ยังไม่มีบัญชี? '}
          <Link to="/register">{reg.firstUser ? 'สร้างบัญชีผู้ดูแลระบบ' : 'สมัครสมาชิก'}</Link>
        </div>
      )}
    </AuthCard>
  );
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const reg = useRegistration();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const registering = useRef(false);

  // a vehicle is needed before the first trip; this guard runs as soon as register() sets the user
  if (user) return <Navigate to={registering.current ? '/vehicles' : '/'} replace />;
  const mismatch = form.confirm.length > 0 && form.password !== form.confirm;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirm) return;
    setBusy(true);
    setError(null);
    registering.current = true;
    try {
      await register(form.name, form.email, form.password);
    } catch (err) {
      registering.current = false;
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <AuthCard title={reg?.firstUser ? 'สร้างบัญชีผู้ดูแลระบบ (ผู้ใช้คนแรก)' : 'สมัครสมาชิก'}>
      {reg && !reg.open ? (
        <div className="alert alert-warning">ปิดรับสมัครสมาชิก กรุณาติดต่อผู้ดูแลระบบ</div>
      ) : (
        <form onSubmit={submit} noValidate>
          <Feedback msg={error ? { type: 'danger', text: error } : null} />
          <div className="mb-3">
            <label className="form-label" htmlFor="name">ชื่อ</label>
            <input id="name" className="form-control" autoComplete="name" required maxLength={100} {...field('name')} />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="remail">อีเมล</label>
            <input id="remail" type="email" className="form-control" autoComplete="username" required {...field('email')} />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="rpass">รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)</label>
            <input id="rpass" type="password" className="form-control" autoComplete="new-password" minLength={8} required {...field('password')} />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="rconfirm">ยืนยันรหัสผ่าน</label>
            <input id="rconfirm" type="password" className={`form-control ${mismatch ? 'is-invalid' : ''}`} autoComplete="new-password" required {...field('confirm')} />
            <div className="invalid-feedback">รหัสผ่านไม่ตรงกัน</div>
          </div>
          <button className="btn btn-primary w-100" disabled={busy || mismatch || form.password.length < 8 || !form.name || !form.email}>
            {busy && <span className="spinner-border spinner-border-sm me-2" />}สมัครสมาชิก
          </button>
        </form>
      )}
      <div className="text-center mt-3"><Link to="/login">กลับไปหน้าเข้าสู่ระบบ</Link></div>
    </AuthCard>
  );
}
