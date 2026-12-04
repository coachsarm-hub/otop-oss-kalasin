// Keep browser requests same-origin; Next.js proxies these paths to the private Railway API.
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1';

export type UserRole =
  | 'ENTREPRENEUR'
  | 'AMPHOE_OFFICER'
  | 'PROVINCE_OFFICER'
  | 'CENTRAL_OFFICER'
  | 'SYSTEM_ADMIN'
  | 'CONTENT_EDITOR';

export type ServiceType = 'PRODUCT_DEVELOPMENT' | 'STANDARDS' | 'FUNDING' | 'MARKET_ACCESS';

export type RequestStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'TRIAGE'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_USER'
  | 'COMPLETED'
  | 'CLOSED'
  | 'REJECTED';

export interface AreaItem {
  code: string;
  nameTh: string;
  provinceCode: string;
  active?: boolean;
}

export interface OrganizationImportRow {
  rowNumber: number;
  status: string;
  issues?: string[];
  data?: { name: string; amphoeCode: string; otopRegistrationRef: string; contactName?: string | null; contactPhone?: string | null };
  organizationId?: string;
  existingName?: string;
}

export interface OrganizationImportPreview {
  sourceName: string;
  rows: OrganizationImportRow[];
  counts: Record<string, number>;
  canApply: boolean;
}

export interface UserInvitationSummary {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  amphoeCode?: string | null;
  isPasswordReset: boolean;
  expiresAt: string;
  usedAt?: string | null;
  createdAt: string;
}

export interface OhkStatus {
  configured: boolean;
  mode: 'LINK_ONLY' | 'CONTRACT_REQUIRED';
  ready: boolean;
  reason: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  amphoeCode?: string | null;
  organizationIds?: string[];
}

export interface AdminSettings {
  integrations: Record<string, { configured: boolean; updatedAt: string | null }>;
  templates: Array<{ key: string; subject: string; body: string }>;
  forms: Array<{ serviceType: ServiceType; title: string; fields: Array<{ key: string; label: string; type: 'text' | 'textarea' | 'checkbox'; required: boolean }>; active: boolean }>;
}

export async function getAdminSettings(): Promise<AdminSettings> {
  const json = await apiRequest<{ data: AdminSettings }>('/admin/settings'); return json.data;
}

export async function getAdminServiceForms(): Promise<AdminSettings['forms']> {
  const json = await apiRequest<{ data: AdminSettings['forms'] }>('/admin/service-forms'); return json.data;
}

export async function saveAdminSettings(payload: {
  integrations?: { openAiApiKey?: string; openAiModel?: string; resendApiKey?: string; emailFrom?: string };
  templates?: AdminSettings['templates'];
  forms?: AdminSettings['forms'];
}): Promise<void> {
  await apiRequest('/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
}

export async function listLandingDrafts(): Promise<Array<{ id: string; slug: string; title: string; status: string; content: Record<string, unknown> }>> {
  const json = await apiRequest<{ data: Array<{ id: string; slug: string; title: string; status: string; content: Record<string, unknown> }> }>('/landing/drafts'); return json.data;
}

export interface OrganizationItem {
  id: string;
  name: string;
  amphoeCode: string;
  contactName?: string | null;
  contactPhone?: string | null;
  otopRegistrationRef?: string | null;
  amphoe?: { code: string; nameTh: string };
}

export interface FeaturedOhkProduct {
  id: string;
  organizationId?: string;
  productName: string;
  url: string;
  description?: string | null;
  imageUrl?: string | null;
  featured: boolean;
  published: boolean;
  sortOrder: number;
  organization: { id?: string; name: string; amphoeCode: string; amphoe?: { nameTh: string } };
}

export async function listFeaturedOhkProducts(manage = false): Promise<FeaturedOhkProduct[]> {
  const path = manage ? '/ohk/featured/manage' : '/ohk/featured';
  const json = await apiRequest<{ data: FeaturedOhkProduct[] }>(path);
  return json.data || [];
}

export async function listFeaturedProductOrganizations(): Promise<OrganizationItem[]> {
  const json = await apiRequest<{ data: OrganizationItem[] }>('/ohk/featured/manage/organizations');
  return json.data || [];
}

export async function createFeaturedOhkProduct(payload: {
  organizationId: string; productName: string; url: string; description?: string;
  imageUrl?: string; featured?: boolean; published?: boolean; sortOrder?: number;
}): Promise<FeaturedOhkProduct> {
  const json = await apiRequest<{ data: FeaturedOhkProduct }>('/ohk/featured/manage', { method: 'POST', body: JSON.stringify(payload) });
  return json.data;
}

export async function updateFeaturedOhkProduct(id: string, payload: Partial<Pick<FeaturedOhkProduct, 'productName' | 'url' | 'description' | 'imageUrl' | 'featured' | 'published' | 'sortOrder'>>): Promise<FeaturedOhkProduct> {
  const json = await apiRequest<{ data: FeaturedOhkProduct }>(`/ohk/featured/manage/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  return json.data;
}

export async function reorderFeaturedOhkProducts(ids: string[]): Promise<void> {
  await apiRequest('/ohk/featured/manage/reorder', { method: 'POST', body: JSON.stringify({ ids }) });
}

export interface ServiceEventItem {
  id: string;
  type: string;
  fromStatus?: RequestStatus | null;
  toStatus?: RequestStatus | null;
  note?: string | null;
  createdAt: string;
}

export interface ServiceRequestItem {
  id: string;
  organizationId: string;
  serviceType: ServiceType;
  status: RequestStatus;
  subject: string;
  description: string;
  submittedAt: string;
  organization?: { id: string; name: string; amphoeCode: string };
  events?: ServiceEventItem[];
  attachments?: Array<{ id: string; originalName: string; contentType: string; sizeBytes: number }>;
}

export interface DashboardSummary {
  organizationCount: number;
  totalRequests: number;
  byStatus: Record<string, number>;
  byServiceType: Record<string, number>;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (res.status === 401 && !['/auth/login', '/auth/refresh', '/auth/logout'].includes(path)) {
    const refresh = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    }).catch(() => null);
    if (refresh?.ok) {
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
    }
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json?.error?.message || `คำขอผิดพลาด (${res.status})`;
    throw new Error(message);
  }
  return json as T;
}

export async function fetchAreas(): Promise<AreaItem[]> {
  try {
    const json = await apiRequest<{ data: AreaItem[] }>('/areas');
    return Array.isArray(json?.data) ? json.data : [];
  } catch {
    return [];
  }
}

export async function fetchOhkStatus(): Promise<OhkStatus | null> {
  try {
    return await apiRequest<OhkStatus>('/ohk/status');
  } catch {
    return null;
  }
}

export async function login(email: string, password: string): Promise<{ user: AuthUser }> {
  const json = await apiRequest<{ data: { user: AuthUser } }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return json.data;
}

export async function logout(): Promise<void> {
  await apiRequest('/auth/logout', { method: 'POST' });
}

export async function getMe(): Promise<AuthUser | null> {
  try {
    const json = await apiRequest<{ data: AuthUser }>('/auth/me');
    return json.data;
  } catch {
    return null;
  }
}

export async function listOrganizations(query = ''): Promise<OrganizationItem[]> {
  const params = new URLSearchParams({ limit: '100' });
  if (query.trim()) params.set('q', query.trim());
  const json = await apiRequest<{ data: OrganizationItem[] }>(`/organizations?${params.toString()}`);
  return json.data || [];
}

export async function createOrganization(payload: {
  name: string;
  amphoeCode: string;
  contactName?: string;
  contactPhone?: string;
  otopRegistrationRef?: string;
}): Promise<OrganizationItem> {
  const json = await apiRequest<{ data: OrganizationItem }>('/organizations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return json.data;
}

export async function updateOrganization(id: string, payload: Partial<{
  name: string; amphoeCode: string; contactName: string; contactPhone: string; otopRegistrationRef: string;
}>): Promise<OrganizationItem> {
  const json = await apiRequest<{ data: OrganizationItem }>(`/organizations/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  return json.data;
}

export async function previewOrganizationImport(sourceName: string, rows: unknown[]): Promise<OrganizationImportPreview> {
  const json = await apiRequest<{ data: OrganizationImportPreview }>('/imports/organizations/preview', {
    method: 'POST', body: JSON.stringify({ sourceName, rows }),
  });
  return json.data;
}

export async function applyOrganizationImport(sourceName: string, rows: unknown[]): Promise<{ createdCount: number; updatedCount: number; batch: { id: string } }> {
  const json = await apiRequest<{ data: { createdCount: number; updatedCount: number; batch: { id: string } } }>('/imports/organizations/apply', {
    method: 'POST', body: JSON.stringify({ sourceName, rows }),
  });
  return json.data;
}

export async function createUserInvitation(payload: { email: string; displayName?: string; role?: UserRole; amphoeCode?: string; resetExisting?: boolean }): Promise<UserInvitationSummary & { activationToken: string }> {
  const json = await apiRequest<{ data: UserInvitationSummary & { activationToken: string } }>('/users/invitations', {
    method: 'POST', body: JSON.stringify(payload),
  });
  return json.data;
}

export async function createBulkOfficerInvitations(invitations: Array<{ email: string; displayName: string; amphoeCode: string }>): Promise<Array<{ email: string; displayName: string; amphoeCode: string; activationToken: string; expiresAt: string }>> {
  const json = await apiRequest<{ data: Array<{ email: string; displayName: string; amphoeCode: string; activationToken: string; expiresAt: string }> }>('/users/invitations/bulk', { method: 'POST', body: JSON.stringify({ invitations }) }); return json.data;
}

export async function listUserInvitations(): Promise<UserInvitationSummary[]> {
  const json = await apiRequest<{ data: UserInvitationSummary[] }>('/users/invitations');
  return json.data || [];
}

export async function acceptUserInvitation(token: string, password: string): Promise<void> {
  await apiRequest('/auth/accept-invite', { method: 'POST', body: JSON.stringify({ token, password }) });
}

export async function listAdminServiceSessions(filters: { from?: string; to?: string; serviceType?: ServiceType }): Promise<AdminServiceSession[]> {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.serviceType) params.set('serviceType', filters.serviceType);
  params.set('limit', '500');
  const json = await apiRequest<{ data: AdminServiceSession[] }>(`/service-chat/admin/sessions?${params.toString()}`);
  return json.data || [];
}

export async function createServiceReport(sessionId: string, payload: { outcome: string; actionFlags: string[]; notes: string; formData?: Record<string, string | boolean> }): Promise<void> {
  await apiRequest(`/service-chat/admin/sessions/${sessionId}/reports`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function listAdminSessionMessages(sessionId: string): Promise<ServiceChatMessage[]> {
  const json = await apiRequest<{ data: ServiceChatMessage[] }>(`/service-chat/admin/sessions/${sessionId}/messages`);
  return json.data || [];
}

export interface ManagedUserItem extends AuthUser {
  active: boolean;
  createdAt: string;
}

export async function listUsers(filters: { role?: UserRole; amphoeCode?: string; limit?: number } = {}): Promise<ManagedUserItem[]> {
  const params = new URLSearchParams();
  if (filters.role) params.set('role', filters.role);
  if (filters.amphoeCode) params.set('amphoeCode', filters.amphoeCode);
  params.set('limit', String(filters.limit || 100));
  const json = await apiRequest<{ data: ManagedUserItem[] }>(`/users?${params.toString()}`);
  return json.data || [];
}

export async function updateUserAccount(
  userId: string,
  payload: { active?: boolean; role?: UserRole; amphoeCode?: string | null }
): Promise<ManagedUserItem> {
  const json = await apiRequest<{ data: ManagedUserItem }>(`/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return json.data;
}

export interface AuditLogItem {
  id: string;
  actorId?: string | null;
  actor?: { id: string; displayName: string; email: string; role: UserRole } | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  createdAt: string;
}

export async function listAuditLogs(filters: { resourceType?: string; limit?: number } = {}): Promise<AuditLogItem[]> {
  const params = new URLSearchParams();
  if (filters.resourceType) params.set('resourceType', filters.resourceType);
  params.set('limit', String(filters.limit || 80));
  const json = await apiRequest<{ data: AuditLogItem[] }>(`/audit?${params.toString()}`);
  return json.data || [];
}

export async function listServiceRequests(status?: string): Promise<ServiceRequestItem[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}&limit=50` : '?limit=50';
  const json = await apiRequest<{ data: ServiceRequestItem[] }>(`/service-requests${qs}`);
  return json.data || [];
}

export async function getServiceRequest(requestId: string): Promise<ServiceRequestItem> {
  const json = await apiRequest<{ data: ServiceRequestItem }>(`/service-requests/${requestId}`);
  return json.data;
}

export async function createServiceRequest(
  payload: {
    organizationId: string;
    serviceType: ServiceType;
    subject: string;
    description: string;
  },
  idempotencyKey?: string
): Promise<ServiceRequestItem> {
  const json = await apiRequest<{ data: ServiceRequestItem }>('/service-requests', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  });
  return json.data;
}


export async function uploadAttachment(serviceRequestId: string, file: File): Promise<{ id: string; originalName: string }> {
  const metadata = await apiRequest<{ data: { id: string } }>('/attachments', {
    method: 'POST',
    body: JSON.stringify({
      serviceRequestId,
      originalName: file.name,
      contentType: file.type,
      sizeBytes: file.size,
    }),
  });
  const response = await fetch(`${API_BASE_URL}/attachments/${metadata.data.id}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
    credentials: 'include',
    cache: 'no-store',
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result?.error?.message || `อัปโหลดไฟล์ไม่สำเร็จ (${response.status})`);
  }
  return { id: metadata.data.id, originalName: file.name };
}

export async function updateServiceRequest(
  requestId: string,
  payload: { status?: RequestStatus; note?: string },
  idempotencyKey?: string
): Promise<ServiceRequestItem> {
  const json = await apiRequest<{ data: ServiceRequestItem }>(`/service-requests/${requestId}`, {
    method: 'PATCH',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  });
  return json.data;
}

export async function assignServiceRequest(
  requestId: string,
  payload: { assigneeId: string; note?: string }
): Promise<void> {
  await apiRequest(`/service-requests/${requestId}/assignments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const json = await apiRequest<{ data: DashboardSummary }>('/dashboard/summary');
  return json.data;
}

export async function saveLandingDraft(payload: {
  slug: string;
  title: string;
  locale: string;
  content: Record<string, unknown>;
}): Promise<{ id: string; version: number; status: string }> {
  const json = await apiRequest<{ data: { id: string; version: number; status: string } }>('/landing/drafts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return json.data;
}

export async function publishLandingPage(id: string): Promise<{ id: string; status: string; version: number }> {
  const json = await apiRequest<{ data: { id: string; status: string; version: number } }>(`/landing/${id}/publish`, {
    method: 'POST',
  });
  return json.data;
}


export interface RagAdminDocument {
  id: string;
  title: string;
  sourceUri?: string | null;
  sourceType: string;
  visibility: 'PUBLIC' | 'STAFF';
  amphoeCode?: string | null;
  ingestStatus: string;
  createdAt: string;
  _count?: { chunks: number };
  chunkCount: number;
}

export async function listRagDocuments(): Promise<RagAdminDocument[]> {
  const json = await apiRequest<{ data: Array<Omit<RagAdminDocument, 'chunkCount'> & { _count: { chunks: number } }> }>('/admin/rag/documents');
  return json.data.map((doc) => ({ ...doc, chunkCount: doc._count?.chunks || 0 }));
}

export async function createRagDocument(payload: {
  title: string;
  sourceUri?: string;
  visibility: 'PUBLIC' | 'STAFF';
  amphoeCode?: string | null;
  content: string;
}): Promise<RagAdminDocument> {
  const json = await apiRequest<{ data: RagAdminDocument }>('/admin/rag/documents', { method: 'POST', body: JSON.stringify(payload) });
  return json.data;
}

export async function approveRagDocument(id: string): Promise<void> {
  await apiRequest(`/admin/rag/documents/${id}/approve`, { method: 'POST' });
}

export async function rejectRagDocument(id: string): Promise<void> {
  await apiRequest(`/admin/rag/documents/${id}/reject`, { method: 'POST' });
}

export async function fetchRagSourcePreview(sourceUri: string): Promise<{ sourceUri: string; title: string; content: string; requiresReview: boolean }> {
  const json = await apiRequest<{ data: { sourceUri: string; title: string; content: string; requiresReview: boolean } }>('/admin/rag/fetch-preview', {
    method: 'POST', body: JSON.stringify({ sourceUri }),
  });
  return json.data;
}

export interface RagCitation {
  documentId: string;
  title: string;
  sourceType: string;
  sourceUri?: string | null;
}

export interface RagQueryResult {
  found: boolean;
  audience: 'PUBLIC' | 'STAFF';
  answer: string;
  citations: RagCitation[];
}

export interface ServiceChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: RagCitation[] | null;
  createdAt: string;
}

export interface ServiceChatSession {
  id: string;
  identityType: 'ENTREPRENEUR' | 'GENERAL';
  displayName: string;
  amphoeCode: string;
  serviceType?: ServiceType | null;
  organization?: { id: string; name: string; amphoeCode: string; amphoe?: { nameTh: string } } | null;
  expiresAt: string;
  messages?: ServiceChatMessage[];
}

export interface AdminServiceSession {
  id: string;
  identityType: string;
  displayName: string;
  phone?: string | null;
  amphoeCode: string;
  serviceType?: ServiceType | null;
  organizationId?: string | null;
  organization?: { name: string } | null;
  createdAt: string;
  messageCount: number;
  reports: Array<{ id: string; outcome: string; actionFlags: string[]; formData: Record<string, string | boolean>; notes: string; createdAt: string; actor: { displayName: string } }>;
}

export async function startServiceChat(payload:
  | { identityType: 'ENTREPRENEUR'; registrationRef: string; displayName: string; serviceType?: ServiceType; consent: true; humanConfirmed: true }
  | { identityType: 'GENERAL'; amphoeCode: string; displayName: string; phone: string; serviceType?: ServiceType; consent: true; humanConfirmed: true }
): Promise<ServiceChatSession> {
  const json = await apiRequest<{ data: ServiceChatSession }>('/service-chat/session', { method: 'POST', body: JSON.stringify(payload) });
  return json.data;
}

export async function getServiceChatSession(): Promise<ServiceChatSession> {
  const json = await apiRequest<{ data: ServiceChatSession }>('/service-chat/session');
  return json.data;
}

export async function sendServiceChatMessage(content: string): Promise<{ userMessage: ServiceChatMessage; assistantMessage: ServiceChatMessage }> {
  const json = await apiRequest<{ data: { userMessage: ServiceChatMessage; assistantMessage: ServiceChatMessage } }>('/service-chat/messages', { method: 'POST', body: JSON.stringify({ content }) });
  return json.data;
}

export async function endServiceChatSession(): Promise<void> {
  await apiRequest('/service-chat/session', { method: 'DELETE' });
}

export async function queryRag(payload: {
  query: string;
  audience?: 'PUBLIC' | 'STAFF';
  amphoeCode?: string;
}): Promise<RagQueryResult> {
  const json = await apiRequest<{ data: RagQueryResult }>('/rag/query', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return json.data;
}
