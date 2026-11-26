import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  ClipboardList,
  LogOut,
  Plus,
  Link as LinkIcon,
  CheckCircle,
  BarChart3,
  GraduationCap,
  ShieldCheck,
  Pencil,
  X,
  Clock3,
  RefreshCw
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

const emptyAssignment = {
  title: '',
  description: '',
  dueDate: '',
  oneDriveUrl: '',
  groupIds: [],
  assignToAllGroups: false
};

function localDateTimeValue(value) {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function formatDate(value) {
  if (!value) return 'No due date';

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Invalid date' : date.toLocaleString();
}

function App() {
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  });

  const [mode, setMode] = useState('login');
  const [tab, setTab] = useState('overview');
  const [groups, setGroups] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [progress, setProgress] = useState([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const [auth, setAuth] = useState({ name: '', email: '', password: '' });
  const [groupForm, setGroupForm] = useState({ name: '', description: '' });
  const [memberEmails, setMemberEmails] = useState({});
  const [assignmentForm, setAssignmentForm] = useState(emptyAssignment);
  const [editingId, setEditingId] = useState(null);

  const headers = useCallback(() => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }), [token]);

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { ...headers(), ...(options.headers || {}) }
    });

    const data = await response.json().catch(() => ({}));

    // A 401 on a protected request means this saved session is no longer valid.
    // Clear it once so the user can sign in again instead of getting repeated 401s.
    if (response.status === 401 && token && !path.startsWith('/auth/')) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      setToken('');
      setUser(null);
      setGroups([]);
      setAssignments([]);
      setAnalytics(null);
      setProgress([]);
      setTab('overview');

      const message = 'Session expired. Please sign in again.';
      setNotice(message);
      throw new Error(message);
    }

    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status})`);
    }

    return data;
  }, [headers, token]);

  const refresh = useCallback(async () => {
    if (!token || !user) return;

    setLoading(true);

    try {
      const [groupData, assignmentData] = await Promise.all([
        api('/groups'),
        api('/assignments')
      ]);

      setGroups(groupData.groups || []);
      setAssignments(assignmentData.assignments || []);

      if (user.role === 'admin') {
        const [analyticsData, progressData] = await Promise.all([
          api('/admin/analytics'),
          api('/admin/progress')
        ]);

        setAnalytics(analyticsData.analytics || null);
        setProgress(progressData.progress || []);
      } else {
        setAnalytics(null);
        setProgress([]);
      }
    } catch (error) {
      setNotice(error.message);
    } finally {
      setLoading(false);
    }
  }, [api, token, user]);

  useEffect(() => {
    if (token && user) refresh();
  }, [token, user, refresh]);

  async function authenticate(event) {
    event.preventDefault();

    try {
      const data = await api(`/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify(auth)
      });

      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setNotice(`Welcome, ${data.user.name}`);
    } catch (error) {
      setNotice(error.message);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken('');
    setUser(null);
    setGroups([]);
    setAssignments([]);
    setAnalytics(null);
    setProgress([]);
    setTab('overview');
    setNotice('');
  }

  async function createGroup(event) {
    event.preventDefault();

    try {
      await api('/groups', {
        method: 'POST',
        body: JSON.stringify(groupForm)
      });

      setGroupForm({ name: '', description: '' });
      setNotice('Group created');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function addMember(groupId) {
    try {
      await api(`/groups/${groupId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: memberEmails[groupId] || '' })
      });

      setMemberEmails(current => ({ ...current, [groupId]: '' }));
      setNotice('Member added');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  function beginEdit(assignment) {
    setEditingId(assignment.id);
    setAssignmentForm({
      title: assignment.title || '',
      description: assignment.description || '',
      dueDate: localDateTimeValue(assignment.due_date),
      oneDriveUrl: assignment.onedrive_url || '',
      groupIds: (assignment.group_ids || []).map(Number),
      assignToAllGroups: false
    });
    setTab('assignments');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingId(null);
    setAssignmentForm(emptyAssignment);
  }

  async function saveAssignment(event) {
    event.preventDefault();

    if (!assignmentForm.assignToAllGroups && assignmentForm.groupIds.length === 0) {
      setNotice('Select at least one group or choose all groups');
      return;
    }

    const payload = {
      ...assignmentForm,
      dueDate: assignmentForm.dueDate
        ? new Date(assignmentForm.dueDate).toISOString()
        : null
    };

    try {
      if (editingId) {
        await api(`/assignments/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        setNotice('Assignment updated successfully');
      } else {
        await api('/assignments', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        setNotice('Assignment published successfully');
      }

      cancelEdit();
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function confirmSubmission(assignment) {
    const groupId = assignment.group_id;

    if (!groupId) {
      setNotice('No assigned group was found for this assignment');
      return;
    }

    const confirmed = window.confirm(
      'Have you uploaded your group work to the external submission location? Select OK only after uploading.'
    );

    if (!confirmed) return;

    try {
      await api(`/assignments/${assignment.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ groupId, submitted: true })
      });

      setNotice('Your submission confirmation has been recorded');
      await refresh();
    } catch (error) {
      setNotice(error.message);
    }
  }

  const navItems = [
    ['overview', 'Overview', BarChart3],
    ['groups', 'Groups', Users],
    ['assignments', 'Assignments', ClipboardList]
  ];

  if (!token || !user) {
    return (
      <div className="min-h-screen grid place-items-center p-5">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl p-8">
          <div className="flex items-center gap-3 mb-8">
            <div className="bg-indigo-600 text-white p-3 rounded-xl">
              <GraduationCap />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Joineazy</h1>
              <p className="text-sm text-slate-500">Student collaboration, simplified</p>
            </div>
          </div>

          <h2 className="text-xl font-semibold mb-1">
            {mode === 'login' ? 'Welcome back' : 'Create your student account'}
          </h2>
          <p className="text-slate-500 text-sm mb-6">Sign in to your assignment workspace.</p>

          <form onSubmit={authenticate} className="space-y-3">
            {mode === 'register' && (
              <input
                required
                className="w-full border rounded-xl p-3"
                placeholder="Full name"
                value={auth.name}
                onChange={event => setAuth({ ...auth, name: event.target.value })}
              />
            )}

            <input
              required
              type="email"
              className="w-full border rounded-xl p-3"
              placeholder="Email address"
              value={auth.email}
              onChange={event => setAuth({ ...auth, email: event.target.value })}
            />

            <input
              required
              minLength="8"
              type="password"
              className="w-full border rounded-xl p-3"
              placeholder="Password (8+ characters)"
              value={auth.password}
              onChange={event => setAuth({ ...auth, password: event.target.value })}
            />

            <button className="w-full bg-indigo-600 text-white rounded-xl p-3 font-semibold">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <button
            className="text-indigo-700 text-sm mt-5"
            onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
          >
            {mode === 'login' ? 'New student? Create an account' : 'Already registered? Sign in'}
          </button>

          {notice && <p className="text-sm text-rose-600 mt-4">{notice}</p>}

          <p className="text-xs text-slate-400 mt-6">
            Admin accounts are provisioned by the system owner. Public registration creates student accounts only.
          </p>
        </div>
      </div>
    );
  }

  const totalConfirmations = assignments.reduce(
    (sum, assignment) => sum + (Number(assignment.confirmations) || 0),
    0
  );

  // Keep expired assignments out of Upcoming and show them in their own section.
  const now = Date.now();
  const upcomingAssignments = assignments
    .filter(assignment => {
      if (!assignment.due_date) return true;
      const dueTime = new Date(assignment.due_date).getTime();
      return Number.isFinite(dueTime) && dueTime >= now;
    })
    .sort((a, b) => {
      if (!a.due_date) return b.due_date ? 1 : 0;
      if (!b.due_date) return -1;
      return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
    })
    .slice(0, 4);

  const overdueAssignments = assignments
    .filter(assignment => {
      if (!assignment.due_date) return false;
      const dueTime = new Date(assignment.due_date).getTime();
      return Number.isFinite(dueTime) && dueTime < now;
    })
    .sort((a, b) => new Date(b.due_date).getTime() - new Date(a.due_date).getTime())
    .slice(0, 4);

  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="w-64 bg-slate-950 text-white p-5 hidden md:flex flex-col shrink-0">
        <div className="flex items-center gap-3 mb-10">
          <div className="bg-indigo-500 p-2 rounded-lg"><GraduationCap /></div>
          <span className="font-bold text-xl">Joineazy</span>
        </div>

        <p className="text-xs uppercase tracking-widest text-slate-500 mb-3">Workspace</p>

        {navItems.map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-3 p-3 rounded-xl text-left mb-1 ${
              tab === id ? 'bg-indigo-600' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Icon size={18} />{label}
          </button>
        ))}

        {user.role === 'admin' && (
          <div className="mt-6 text-xs text-emerald-300 flex gap-2">
            <ShieldCheck size={15} />Administrator access
          </div>
        )}

        <div className="mt-auto border-t border-slate-800 pt-4">
          <div className="text-sm font-semibold">{user.name}</div>
          <div className="text-xs text-slate-400 capitalize">{user.role}</div>
          <button onClick={logout} className="mt-4 flex gap-2 text-sm text-slate-300">
            <LogOut size={16} />Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-5 md:p-10 max-w-7xl mx-auto w-full">
        <header className="flex justify-between items-center mb-5 md:mb-8 gap-4">
          <div>
            <p className="text-sm text-indigo-600 font-semibold">JOINEAZY WORKSPACE</p>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1">
              {tab === 'overview' ? 'Dashboard' : tab === 'groups' ? 'Your groups' : 'Assignments'}
            </h1>
          </div>

          <div className="text-right">
            <p className="font-semibold">{user.name}</p>
            <p className="text-xs text-slate-500 capitalize">{user.role}</p>
            <button onClick={logout} className="md:hidden mt-2 text-xs text-indigo-700">Sign out</button>
          </div>
        </header>

        <nav className="md:hidden flex gap-2 overflow-x-auto mb-5 pb-1">
          {navItems.map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm whitespace-nowrap ${
                tab === id ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-700'
              }`}
            >
              <Icon size={16} />{label}
            </button>
          ))}
        </nav>

        {notice && (
          <div className="bg-indigo-50 text-indigo-800 rounded-xl px-4 py-3 mb-5 text-sm flex justify-between items-center gap-3">
            <span>{notice}</span>
            <button aria-label="Dismiss message" onClick={() => setNotice('')}>×</button>
          </div>
        )}

        {tab === 'overview' && (
          <>
            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
              {[
                [Users, groups.length, 'Groups'],
                [ClipboardList, assignments.length, 'Assignments'],
                [CheckCircle, totalConfirmations, 'Confirmations'],
                [GraduationCap, user.role === 'admin' ? (analytics?.students ?? '—') : 'Student', user.role === 'admin' ? 'Students' : 'Account']
              ].map(([Icon, value, label]) => (
                <div className="bg-white p-5 rounded-2xl border shadow-sm" key={label}>
                  <Icon className="text-indigo-600 mb-3" />
                  <div className="text-2xl font-bold">{value}</div>
                  <div className="text-sm text-slate-500">{label}</div>
                </div>
              ))}
            </div>

            {user.role === 'admin' && analytics && (
              <div className="bg-white rounded-2xl p-5 border mb-5">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="font-bold">Platform analytics</h3>
                  <button onClick={refresh} className="text-xs text-indigo-700 flex items-center gap-1">
                    <RefreshCw size={13} />Refresh
                  </button>
                </div>

                <p className="text-sm text-slate-600">
                  Students: {analytics.students} · Groups: {analytics.groups} · Assignments: {analytics.assignments} · Confirmations: {analytics.confirmations}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                  {[
                    ['Student accounts', analytics.students],
                    ['Groups created', analytics.groups],
                    ['Assignments posted', analytics.assignments],
                    ['Confirmations recorded', analytics.confirmations]
                  ].map(([label, value]) => (
                    <div className="rounded-xl bg-slate-50 p-3" key={label}>
                      <div className="text-xl font-bold">{value}</div>
                      <div className="text-xs text-slate-500">{label}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {user.role === 'admin' && (
              <section className="bg-white border rounded-2xl p-5 mb-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold">Group-wise progress</h3>
                  <span className="text-xs text-slate-400">Student confirmations</span>
                </div>

                {progress.length ? (
                  <div className="space-y-5">
                    {progress.map(item => (
                      <div key={`${item.assignment_id}-${item.group_id}`}>
                        <div className="flex flex-wrap justify-between gap-2 text-sm mb-2">
                          <strong>{item.assignment_title} · {item.group_name}</strong>
                          <span className="text-slate-500">
                            {item.confirmed_count}/{item.student_count} confirmed ({item.completion_percent}%)
                          </span>
                        </div>

                        <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full bg-indigo-600" style={{ width: `${item.completion_percent}%` }} />
                        </div>

                        <div className="mt-3 grid sm:grid-cols-2 gap-2">
                          {item.students.map(student => (
                            <div key={student.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                              <span className="min-w-0">
                                <strong className="block truncate">{student.name}</strong>
                                <span className="text-slate-500 break-all">{student.email}</span>
                              </span>
                              <span className={`shrink-0 font-semibold ${student.confirmed ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {student.confirmed ? 'Confirmed' : 'Pending'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400">No group assignments are available for progress tracking yet.</p>
                )}
              </section>
            )}

            <div className="grid lg:grid-cols-2 gap-5">
              <div className="bg-white rounded-2xl border p-5">
                <h3 className="font-bold mb-3">Recent groups</h3>
                {groups.slice(0, 4).map(group => (
                  <p className="py-2 border-b text-sm" key={group.id}>
                    {group.name}
                    <span className="float-right text-slate-400">
                      {group.member_count} {Number(group.member_count) === 1 ? 'member' : 'members'}
                    </span>
                  </p>
                ))}
                {!groups.length && <p className="text-sm text-slate-400">No groups yet.</p>}
              </div>

              <div className="bg-white rounded-2xl border p-5">
                <h3 className="font-bold mb-3">Upcoming assignments</h3>
                {upcomingAssignments.map(assignment => (
                  <p className="py-2 border-b text-sm" key={`${assignment.id}-${assignment.group_id || 'admin'}`}>
                    {assignment.title}
                    <span className="float-right text-slate-400">
                      {assignment.due_date ? new Date(assignment.due_date).toLocaleDateString() : 'No due date'}
                    </span>
                  </p>
                ))}
                {!upcomingAssignments.length && (
                  <p className="text-sm text-slate-400">No upcoming assignments.</p>
                )}
              </div>

              <div className="bg-white rounded-2xl border p-5">
                <h3 className="font-bold mb-3">Overdue assignments</h3>
                {overdueAssignments.map(assignment => (
                  <p className="py-2 border-b text-sm" key={`${assignment.id}-${assignment.group_id || 'admin'}`}>
                    {assignment.title}
                    <span className="float-right text-rose-600">
                      {new Date(assignment.due_date).toLocaleDateString()}
                    </span>
                  </p>
                ))}
                {!overdueAssignments.length && (
                  <p className="text-sm text-slate-400">No overdue assignments.</p>
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'groups' && (
          <>
            <div className="bg-white border rounded-2xl p-5 mb-5">
              <h3 className="font-bold mb-3">
                {user.role === 'student' ? 'Create a group' : 'Student groups'}
              </h3>

              {user.role === 'student' ? (
                <form onSubmit={createGroup} className="grid md:grid-cols-3 gap-3">
                  <input
                    required
                    className="border rounded-xl p-3 min-w-0"
                    placeholder="Group name"
                    value={groupForm.name}
                    onChange={event => setGroupForm({ ...groupForm, name: event.target.value })}
                  />
                  <input
                    className="border rounded-xl p-3 min-w-0"
                    placeholder="Description (optional)"
                    value={groupForm.description}
                    onChange={event => setGroupForm({ ...groupForm, description: event.target.value })}
                  />
                  <button className="bg-indigo-600 text-white rounded-xl p-3 flex items-center justify-center gap-2">
                    <Plus size={17} />Create group
                  </button>
                </form>
              ) : (
                <p className="text-sm text-slate-500">Review student-created groups and membership counts.</p>
              )}
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {groups.map(group => (
                <div className="bg-white border rounded-2xl p-5" key={group.id}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-bold">{group.name}</h3>
                    <span className="text-xs text-slate-500">
                      {group.member_count} {Number(group.member_count) === 1 ? 'member' : 'members'}
                    </span>
                  </div>

                  <p className="text-sm text-slate-500 mt-1">
                    {group.description || 'No description'} · Created by {group.creator || 'student'}
                  </p>

                  {user.role === 'student' && Number(group.created_by) === Number(user.id) && (
                    <div className="flex gap-2 mt-4">
                      <input
                        className="border rounded-lg p-2 min-w-0 flex-1 text-sm"
                        placeholder="Member email"
                        value={memberEmails[group.id] || ''}
                        onChange={event => setMemberEmails({ ...memberEmails, [group.id]: event.target.value })}
                      />
                      <button
                        onClick={() => addMember(group.id)}
                        className="bg-slate-900 text-white rounded-lg px-3 text-sm"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {!groups.length && <p className="text-sm text-slate-400">No groups have been created yet.</p>}
            </div>
          </>
        )}

        {tab === 'assignments' && (
          <>
            <div className="bg-white border rounded-2xl p-5 mb-5">
              {user.role === 'admin' ? (
                <>
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <h3 className="font-bold">{editingId ? 'Edit assignment' : 'Publish assignment'}</h3>
                    {editingId && (
                      <button onClick={cancelEdit} className="text-sm text-slate-500 flex items-center gap-1">
                        <X size={15} />Cancel edit
                      </button>
                    )}
                  </div>

                  <form onSubmit={saveAssignment} className="grid md:grid-cols-2 gap-3">
                    <input
                      required
                      className="border rounded-xl p-3 min-w-0"
                      placeholder="Assignment title"
                      value={assignmentForm.title}
                      onChange={event => setAssignmentForm({ ...assignmentForm, title: event.target.value })}
                    />

                    <input
                      type="datetime-local"
                      className="border rounded-xl p-3 min-w-0"
                      value={assignmentForm.dueDate}
                      onChange={event => setAssignmentForm({ ...assignmentForm, dueDate: event.target.value })}
                    />

                    <textarea
                      className="border rounded-xl p-3 md:col-span-2"
                      placeholder="Description"
                      rows="3"
                      value={assignmentForm.description}
                      onChange={event => setAssignmentForm({ ...assignmentForm, description: event.target.value })}
                    />

                    <input
                      type="url"
                      className="border rounded-xl p-3 md:col-span-2 min-w-0"
                      placeholder="OneDrive submission URL (optional)"
                      value={assignmentForm.oneDriveUrl}
                      onChange={event => setAssignmentForm({ ...assignmentForm, oneDriveUrl: event.target.value })}
                    />

                    <label className="md:col-span-2 flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={assignmentForm.assignToAllGroups}
                        onChange={event => setAssignmentForm({
                          ...assignmentForm,
                          assignToAllGroups: event.target.checked,
                          groupIds: event.target.checked ? [] : assignmentForm.groupIds
                        })}
                      />
                      Assign to all existing groups
                    </label>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-500 mb-2">
                        Choose specific groups (Ctrl/Cmd + click for multiple)
                      </label>
                      <select
                        multiple
                        disabled={assignmentForm.assignToAllGroups}
                        className="border rounded-xl p-3 w-full min-h-28 disabled:bg-slate-100"
                        value={assignmentForm.groupIds.map(String)}
                        onChange={event => setAssignmentForm({
                          ...assignmentForm,
                          groupIds: [...event.target.selectedOptions].map(option => Number(option.value))
                        })}
                      >
                        {groups.map(group => (
                          <option key={group.id} value={group.id}>{group.name}</option>
                        ))}
                      </select>
                    </div>

                    <button className="bg-indigo-600 text-white rounded-xl p-3 md:col-span-2 font-semibold">
                      {editingId ? 'Save assignment changes' : 'Publish assignment'}
                    </button>
                  </form>
                </>
              ) : (
                <p className="font-semibold">Assignments shared by your professors</p>
              )}
            </div>

            <div className="space-y-4">
              {assignments.map(assignment => (
                <article
                  className="bg-white border rounded-2xl p-5"
                  key={`${assignment.id}-${assignment.group_id || 'admin'}`}
                >
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-lg">{assignment.title}</h3>
                      {assignment.group_name && (
                        <p className="text-xs text-indigo-700 mt-1">Group: {assignment.group_name}</p>
                      )}
                    </div>
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <Clock3 size={14} />{formatDate(assignment.due_date)}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 my-3">
                    {assignment.description || 'No description provided.'}
                  </p>

                  {assignment.onedrive_url && (
                    <a
                      className="inline-flex gap-2 text-indigo-700 text-sm font-semibold break-all"
                      href={assignment.onedrive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <LinkIcon size={16} />Open OneDrive submission link
                    </a>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">
                      {assignment.confirmations || 0} submission confirmations
                      {user.role === 'admin' && assignment.group_count ? ` · ${assignment.group_count} groups` : ''}
                    </span>

                    {user.role === 'admin' ? (
                      <button
                        onClick={() => beginEdit(assignment)}
                        className="bg-slate-900 text-white rounded-lg px-4 py-2 text-sm flex gap-2 items-center"
                      >
                        <Pencil size={15} />Edit assignment
                      </button>
                    ) : (
                      <div className="flex items-center gap-3">
                        <span className={`text-xs font-semibold ${assignment.has_confirmed ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {assignment.has_confirmed ? 'Your confirmation recorded' : 'Your confirmation pending'}
                        </span>
                        <button
                          disabled={assignment.has_confirmed}
                          onClick={() => confirmSubmission(assignment)}
                          className="bg-emerald-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg px-4 py-2 text-sm flex gap-2 items-center"
                        >
                          <CheckCircle size={16} />{assignment.has_confirmed ? 'Confirmed' : 'Confirm submitted'}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}

              {!assignments.length && (
                <p className="text-slate-400 text-sm">No assignments have been published yet.</p>
              )}
            </div>

            {user.role === 'admin' && (
              <section className="bg-white border rounded-2xl p-5 mt-6">
                <h3 className="font-bold mb-4">Submission progress report</h3>

                {progress.length ? (
                  <div className="space-y-5">
                    {progress.map(item => (
                      <div key={`${item.assignment_id}-${item.group_id}`} className="border-b last:border-0 pb-4 last:pb-0">
                        <div className="flex flex-wrap justify-between gap-2 mb-2">
                          <div>
                            <strong>{item.assignment_title}</strong>
                            <p className="text-xs text-slate-500">{item.group_name}</p>
                          </div>
                          <span className="text-sm font-semibold">
                            {item.confirmed_count}/{item.student_count} ({item.completion_percent}%)
                          </span>
                        </div>

                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-indigo-600" style={{ width: `${item.completion_percent}%` }} />
                        </div>

                        <div className="grid sm:grid-cols-2 gap-2 mt-3">
                          {item.students.map(student => (
                            <div key={student.id} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                              <span className="min-w-0">
                                <strong className="block">{student.name}</strong>
                                <span className="text-slate-500 break-all">{student.email}</span>
                              </span>
                              <span className={`shrink-0 font-semibold ${student.confirmed ? 'text-emerald-700' : 'text-amber-700'}`}>
                                {student.confirmed ? 'Confirmed' : 'Pending'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400">
                    Progress details will appear after assignments are assigned to groups.
                  </p>
                )}
              </section>
            )}
          </>
        )}

        <footer className="text-xs text-slate-400 mt-12">
          Joineazy · Student, group and assignment management workspace
        </footer>

        {loading && (
          <div className="fixed bottom-4 right-4 rounded-full bg-slate-900 text-white text-xs px-3 py-2 shadow-lg">
            Updating workspace…
          </div>
        )}
      </main>
    </div>
  );
}

export default App;