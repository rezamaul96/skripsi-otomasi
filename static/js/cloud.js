// Supabase Auth & Cloud Sync Layer for SkripsiFormat (Multi-User Support)
// Loads Supabase JS SDK via ESM CDN only when SUPABASE_URL & SUPABASE_ANON_KEY are configured.

let supabase = null;
let configured = false;
let currentUser = null;

export function isCloudConfigured() {
  return configured && Boolean(supabase);
}

export function getCurrentUser() {
  return currentUser;
}

export async function initCloud(onUserChange) {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return { configured: false, user: null };
    const cfg = await res.json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      configured = false;
      return { configured: false, user: null };
    }

    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    configured = true;

    const { data } = await supabase.auth.getSession();
    currentUser = data?.session?.user || null;

    supabase.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      if (onUserChange) onUserChange(currentUser);
    });

    return { configured: true, user: currentUser };
  } catch (err) {
    console.warn('[SkripsiFormat Cloud] Init skipped:', err);
    configured = false;
    return { configured: false, user: null };
  }
}

export async function signUpWithEmail(email, password, fullName = '') {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { full_name: fullName.trim() } },
  });
  if (error) throw error;
  currentUser = data?.user || null;
  return data;
}

export async function signInWithEmail(email, password) {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  currentUser = data?.user || null;
  return data;
}

export async function signOutCloud() {
  if (!supabase) return;
  await supabase.auth.signOut();
  currentUser = null;
}

export async function cloudListProjects() {
  if (!supabase || !currentUser) return [];
  const { data, error } = await supabase
    .from('thesis_projects')
    .select('id, data, updated_at')
    .eq('user_id', currentUser.id)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => ({
    ...row.data,
    id: row.id,
    updatedAt: row.data?.updatedAt || new Date(row.updated_at).getTime(),
  }));
}

export async function cloudSaveProject(project) {
  if (!supabase || !currentUser) return null;
  const payload = {
    user_id: currentUser.id,
    id: project.id,
    title: project.metadata?.title || 'Tanpa Judul',
    mode: project.mode || 'skripsi',
    data: project,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('thesis_projects')
    .upsert(payload, { onConflict: 'user_id,id' });
  if (error) throw error;
  return project;
}

export async function cloudDeleteProject(projectId) {
  if (!supabase || !currentUser) return;
  await supabase
    .from('thesis_snapshots')
    .delete()
    .eq('user_id', currentUser.id)
    .eq('project_id', projectId);
  const { error } = await supabase
    .from('thesis_projects')
    .delete()
    .eq('user_id', currentUser.id)
    .eq('id', projectId);
  if (error) throw error;
}

export async function cloudSaveSnapshot(project, label) {
  if (!supabase || !currentUser) return null;
  const snapId = `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const snap = {
    id: snapId,
    projectId: project.id,
    label: label || `Snapshot ${new Date().toLocaleString('id-ID')}`,
    createdAt: Date.now(),
    data: JSON.parse(JSON.stringify(project)),
  };
  const { error } = await supabase.from('thesis_snapshots').insert({
    user_id: currentUser.id,
    id: snap.id,
    project_id: snap.projectId,
    label: snap.label,
    data: snap.data,
    created_at: new Date(snap.createdAt).toISOString(),
  });
  if (error) throw error;
  return snap;
}

export async function cloudListSnapshots(projectId) {
  if (!supabase || !currentUser) return [];
  const { data, error } = await supabase
    .from('thesis_snapshots')
    .select('id, project_id, label, data, created_at')
    .eq('user_id', currentUser.id)
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    label: row.label,
    createdAt: new Date(row.created_at).getTime(),
    data: row.data,
  }));
}

export async function cloudDeleteSnapshot(snapshotId) {
  if (!supabase || !currentUser) return;
  const { error } = await supabase
    .from('thesis_snapshots')
    .delete()
    .eq('user_id', currentUser.id)
    .eq('id', snapshotId);
  if (error) throw error;
}

export async function migrateLocalProjectsToCloud(localProjects = []) {
  if (!supabase || !currentUser) throw new Error('Silakan login terlebih dahulu.');
  let count = 0;
  for (const proj of localProjects) {
    if (!proj || !proj.id) continue;
    await cloudSaveProject(proj);
    count += 1;
  }
  return count;
}
