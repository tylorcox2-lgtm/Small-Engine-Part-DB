import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const client = axios.create({
  baseURL: API,
  withCredentials: true,
  timeout: 60000,
});

export const api = {
  health: () => client.get("/health").then((r) => r.data),
  me: () => client.get("/auth/me").then((r) => r.data),
  loginUrl: () => client.get("/auth/login").then((r) => r.data),
  logout: () => client.post("/auth/logout").then((r) => r.data),

  register: (payload) => client.post("/auth/register", payload).then((r) => r.data),
  passwordLogin: (payload) => client.post("/auth/login", payload).then((r) => r.data),
  resendVerification: (payload) => client.post("/auth/resend_verification", payload).then((r) => r.data),

  submitSuggestion: (payload) => client.post("/suggestions", payload).then((r) => r.data),
  listSuggestions: (status) => client.get("/suggestions", { params: status ? { status } : {} }).then((r) => r.data),
  markSuggestion: (id, status) => client.post(`/suggestions/${id}/mark`, null, { params: { status } }).then((r) => r.data),

  submitRating: (payload) => client.post("/ratings", payload).then((r) => r.data),
  listRatings: () => client.get("/ratings").then((r) => r.data),

  submitCorrection: (payload) => client.post("/corrections", payload).then((r) => r.data),
  listCorrections: (status) => client.get("/corrections", { params: status ? { status } : {} }).then((r) => r.data),
  markCorrection: (id, status) => client.post(`/corrections/${id}/mark`, null, { params: { status } }).then((r) => r.data),

  saveBuild: (payload) => client.post("/user_builds", payload).then((r) => r.data),
  listBuilds: () => client.get("/user_builds").then((r) => r.data),
  deleteBuild: (id) => client.delete(`/user_builds/${id}`).then((r) => r.data),
  patchBuild: (id, payload) => client.patch(`/user_builds/${id}`, payload).then((r) => r.data),
  publicBuilds: (limit) => client.get("/builds/public", { params: { limit: limit || 30 } }).then((r) => r.data),
  buildPublic: (id) => client.get(`/builds/${id}`).then((r) => r.data),
  userBuilds: (uid) => client.get(`/users/${uid}/builds`).then((r) => r.data),

  profileMe: () => client.get("/profile/me").then((r) => r.data),
  profileUpdate: (payload) => client.put("/profile/me", payload).then((r) => r.data),
  profilePublic: (uid) => client.get(`/profile/${uid}`).then((r) => r.data),
  profileBrowse: (limit) => client.get("/profile/browse", { params: { limit: limit || 50 } }).then((r) => r.data),
  follow: (uid) => client.post(`/follow/${uid}`).then((r) => r.data),
  unfollow: (uid) => client.delete(`/follow/${uid}`).then((r) => r.data),

  connectSheet: (idOrUrl) =>
    client.post("/sheets/connect", { spreadsheet_id_or_url: idOrUrl }).then((r) => r.data),
  tabs: () => client.get("/sheets/tabs").then((r) => r.data),
  tabData: (tab) => client.get(`/sheets/data`, { params: { tab } }).then((r) => r.data),
  writeCell: (payload) => client.post("/sheets/write_cell", payload).then((r) => r.data),
  appendRow: (payload) => client.post("/sheets/append", payload).then((r) => r.data),

  chat: (payload) => client.post("/ai/chat", payload).then((r) => r.data),
  chatHistory: (sessionId) => client.get(`/ai/chat/${sessionId}`).then((r) => r.data),
  audit: (payload) => client.post("/ai/audit", payload).then((r) => r.data),
  build: (payload) => client.post("/ai/build", payload).then((r) => r.data),
  research: (payload) => client.post("/ai/research", payload).then((r) => r.data),

  approvals: (status) => client.get("/approvals", { params: status ? { status } : {} }).then((r) => r.data),
  createApproval: (payload) => client.post("/approvals", payload).then((r) => r.data),
  approve: (id) => client.post(`/approvals/${id}/approve`).then((r) => r.data),
  reject: (id) => client.post(`/approvals/${id}/reject`).then((r) => r.data),

  partsOptions: () => client.get("/parts/options").then((r) => r.data),

  agentStatus: () => client.get("/agent/status").then((r) => r.data),
  agentSettings: (payload) => client.post("/agent/settings", payload).then((r) => r.data),
  agentRunOnce: () => client.post("/agent/run_once").then((r) => r.data),
  agentRuns: (limit = 20) => client.get("/agent/runs", { params: { limit } }).then((r) => r.data),
  agentResearchRow: (payload) => client.post("/agent/research_row", payload).then((r) => r.data),

  uploadImage: (file) => {
    const form = new FormData();
    form.append("file", file);
    return client.post("/uploads/image", form, { headers: { "Content-Type": "multipart/form-data" } }).then((r) => r.data);
  },
  helpUpload: (file) => {
    const form = new FormData();
    form.append("file", file);
    return client.post("/help/media", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 180000 }).then((r) => r.data);
  },
  helpTags: () => client.get("/help/tags").then((r) => r.data),
  helpList: (scope, tag) => client.get("/help/posts", { params: { scope, ...(tag ? { tag } : {}) } }).then((r) => r.data),
  helpGet: (id) => client.get(`/help/posts/${id}`).then((r) => r.data),
  helpCreate: (payload) => client.post("/help/posts", payload, { timeout: 120000 }).then((r) => r.data),
  helpShare: (id, shared) => client.patch(`/help/posts/${id}`, { shared }).then((r) => r.data),
  helpDelete: (id) => client.delete(`/help/posts/${id}`).then((r) => r.data),
  helpReply: (id, body) => client.post(`/help/posts/${id}/replies`, { body }).then((r) => r.data),
  auditAll: (payload) => client.post("/ai/audit_all", payload, { timeout: 300000 }).then((r) => r.data),

  cellMetadata: (tab) => client.get("/sheets/cell_metadata", { params: { tab } }).then((r) => r.data),
  cellHistory: (tab, row_index, column) => client.get("/sheets/cell_history", { params: { tab, row_index, column } }).then((r) => r.data),
  confidenceHeatmap: () => client.get("/sheets/confidence_heatmap").then((r) => r.data),

  compatBuild: () => client.post("/compatibility/build", {}, { timeout: 300000 }).then((r) => r.data),
  compatGet: () => client.get("/compatibility/matrix").then((r) => r.data),

  listSources: () => client.get("/sources").then((r) => r.data),
  addSource: (payload) => client.post("/sources", payload).then((r) => r.data),
  updateSource: (id, payload) => client.patch(`/sources/${id}`, payload).then((r) => r.data),
  deleteSource: (id) => client.delete(`/sources/${id}`).then((r) => r.data),
  seedDefaultSources: () => client.post("/sources/seed_defaults").then((r) => r.data),

  addColumn: (payload) => client.post("/sheets/add_column", payload).then((r) => r.data),
  addTab: (payload) => client.post("/sheets/add_tab", payload).then((r) => r.data),
  findImages: (payload) => client.post("/agent/find_images", payload).then((r) => r.data),
  architectPlan: (instruction) => client.post("/architect/plan", { instruction }).then((r) => r.data),
  architectExecute: (planId) => client.post("/architect/execute", { plan_id: planId }).then((r) => r.data),
};
