import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

class ApiClient {
  private client: AxiosInstance;
  private refreshPromise: Promise<string | null> | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_URL,
      headers: { 'Content-Type': 'application/json' },
      timeout: 30000,
    });

    this.client.interceptors.request.use((config) => {
      const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
      if (token) config.headers.Authorization = `Bearer ${token}`;
      return config;
    });

    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const originalRequest = error.config as RetryableRequestConfig | undefined;
        const status = error.response?.status;

        if (
          status === 401 &&
          originalRequest &&
          !originalRequest._retry &&
          !originalRequest.url?.includes('/auth/login') &&
          !originalRequest.url?.includes('/auth/register') &&
          !originalRequest.url?.includes('/auth/refresh') &&
          typeof window !== 'undefined'
        ) {
          originalRequest._retry = true;
          const newAccessToken = await this.tryRefreshToken();
          if (newAccessToken) {
            originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
            return this.client(originalRequest);
          }

          localStorage.removeItem('auth_token');
          localStorage.removeItem('auth_refresh_token');
          localStorage.removeItem('auth_user');
          if (!window.location.pathname.startsWith('/login')) {
            window.location.href = '/login';
          }
        }
        return Promise.reject(error);
      },
    );
  }

  private async tryRefreshToken(): Promise<string | null> {
    if (typeof window === 'undefined') return null;
    const refreshToken = localStorage.getItem('auth_refresh_token');
    if (!refreshToken) return null;

    if (!this.refreshPromise) {
      this.refreshPromise = axios
        .post(`${API_URL}/auth/refresh`, { refreshToken })
        .then((res) => {
          const { accessToken, refreshToken: nextRefresh } = res.data;
          if (accessToken) localStorage.setItem('auth_token', accessToken);
          if (nextRefresh) localStorage.setItem('auth_refresh_token', nextRefresh);
          return accessToken as string;
        })
        .catch(() => null)
        .finally(() => {
          this.refreshPromise = null;
        });
    }

    return this.refreshPromise;
  }

  // Auth
  async login(data: { email: string; password: string }) {
    const { data: res } = await this.client.post('/auth/login', data);
    return res;
  }

  async register(data: {
    name: string;
    email: string;
    password: string;
    gender?: string;
    dateOfBirth?: string;
  }) {
    const { data: res } = await this.client.post('/auth/register', data);
    return res;
  }

  async logout(refreshToken?: string) {
    const { data: res } = await this.client.post('/auth/logout', { refreshToken });
    return res;
  }

  async getMe() {
    const { data } = await this.client.get('/auth/me');
    return data;
  }

  async updateMe(data: { name?: string; phone?: string; gender?: string; dateOfBirth?: string }) {
    const { data: res } = await this.client.patch('/users/me', data);
    return res;
  }

  // Packages
  async getPackages(filters?: { category?: string; lifeStage?: string; gender?: string; search?: string }) {
    const params = new URLSearchParams();
    if (filters?.category) params.append('category', filters.category);
    if (filters?.lifeStage) params.append('lifeStage', filters.lifeStage);
    if (filters?.gender) params.append('gender', filters.gender);
    if (filters?.search) params.append('search', filters.search);
    const qs = params.toString();
    const { data } = await this.client.get(qs ? `/packages?${qs}` : '/packages');
    return data;
  }

  async getPackage(code: string) {
    const { data } = await this.client.get(`/packages/${code}`);
    return data;
  }

  async getRecommendedPackages() {
    const { data } = await this.client.get('/packages/recommended');
    return data;
  }

  async getWomensHealthPackages() {
    const { data } = await this.client.get('/packages/womens-health');
    return data;
  }

  // Bookings
  async getBookings() {
    const { data } = await this.client.get('/bookings');
    return data;
  }

  async createBooking(data: {
    packageCode: string;
    targetUserId?: string;
    preferredDate?: string;
    preferredTimeSlot?: string;
    addressId?: string;
    notes?: string;
  }) {
    const { data: response } = await this.client.post('/bookings', data);
    return response;
  }

  async getBooking(id: string) {
    const { data } = await this.client.get(`/bookings/${id}`);
    return data;
  }

  async confirmPayment(bookingId: string, data?: { paymentMethod?: string; paymentId?: string }) {
    const { data: response } = await this.client.post(`/bookings/${bookingId}/pay`, data || {});
    return response;
  }

  async cancelBooking(id: string) {
    const { data } = await this.client.delete(`/bookings/${id}`);
    return data;
  }

  async rescheduleBooking(data: { bookingId: string; newDate: string; newTimeSlot: string }) {
    const { data: response } = await this.client.patch(`/bookings/${data.bookingId}/reschedule`, {
      newDate: data.newDate,
      newTimeSlot: data.newTimeSlot,
    });
    return response;
  }

  async calculateCycleDay(data: { lastMenstrualDate: string; cycleLength?: number }) {
    const { data: response } = await this.client.post('/bookings/calculate-cycle-day', data);
    return response;
  }

  async getOptimalSlots(packageCode: string, params?: { lmp?: string; cycleLength?: number }) {
    const { data } = await this.client.get(`/bookings/optimal-slots/${packageCode}`, { params });
    return data;
  }

  // Reports
  async getMyReports() {
    const { data } = await this.client.get('/reports');
    return data;
  }

  async getLabInterpretation(bookingId: string) {
    const { data } = await this.client.get(`/reports/${bookingId}/interpretation`);
    return data;
  }

  async getReport(bookingId: string) {
    const { data } = await this.client.get(`/reports/${bookingId}`);
    return data;
  }

  async downloadReport(bookingId: string) {
    const { data } = await this.client.get(`/reports/${bookingId}/download`, { responseType: 'blob' });
    return data;
  }

  // Health Profile
  async getHealthProfile() {
    const { data } = await this.client.get('/health-profile');
    return data;
  }

  async updateHealthProfile(data: Record<string, unknown>) {
    const { data: response } = await this.client.post('/health-profile', data);
    return response;
  }

  async lifeStageWizard(data: Record<string, unknown>) {
    const { data: response } = await this.client.post('/health-profile/wizard', data);
    return response;
  }

  async getHealthRecommendations() {
    const { data } = await this.client.get('/health-profile/recommendations');
    return data;
  }

  async verifyReportPin(pin: string): Promise<{ valid: boolean }> {
    const { data } = await this.client.post('/health-profile/verify-pin', { pin });
    return data;
  }

  // Addresses
  async getAddresses() {
    const { data } = await this.client.get('/addresses');
    return data;
  }

  async createAddress(data: {
    label: string;
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postalCode: string;
    country?: string;
    isDefault?: boolean;
  }) {
    const { data: res } = await this.client.post('/addresses', data);
    return res;
  }

  async updateAddress(id: string, data: Record<string, unknown>) {
    const { data: res } = await this.client.patch(`/addresses/${id}`, data);
    return res;
  }

  async deleteAddress(id: string) {
    const { data } = await this.client.delete(`/addresses/${id}`);
    return data;
  }

  // Family
  async getFamilyMembers() {
    const { data } = await this.client.get('/family');
    return data;
  }

  async addFamilyMember(data: {
    name: string;
    relationship: string;
    email?: string;
    gender?: string;
    dateOfBirth?: string;
    canManage?: boolean;
  }) {
    const { data: res } = await this.client.post('/family', data);
    return res;
  }

  async removeFamilyMember(id: string) {
    const { data } = await this.client.delete(`/family/${id}`);
    return data;
  }

  // Clinical Orders & Provider Portal
  async getMyClinicalOrders() {
    const { data } = await this.client.get('/clinical-orders/my-orders');
    return data;
  }

  async getProviderClinicalOrders() {
    const { data } = await this.client.get('/clinical-orders');
    return data;
  }

  async createClinicalOrder(data: {
    patientId: string;
    packageId: string;
    clinicalNotes: string;
    organInventory: { ovaries: boolean; uterus: boolean; prostate: boolean; breasts?: boolean };
    bookingId?: string;
  }) {
    const { data: res } = await this.client.post('/clinical-orders', data);
    return res;
  }

  async updateClinicalOrderStatus(id: string, status: string) {
    const { data: res } = await this.client.patch(`/clinical-orders/${id}/status`, { status });
    return res;
  }

  async searchPatients(search?: string) {
    const { data } = await this.client.get('/users/patients', { params: search ? { search } : undefined });
    return data;
  }

  // Notifications
  async getNotifications() {
    const { data } = await this.client.get('/notifications');
    return data as {
      items: Array<{
        id: string;
        title: string;
        message: string;
        link?: string | null;
        readAt?: string | null;
        createdAt: string;
      }>;
      unreadCount: number;
    };
  }

  async markNotificationRead(id: string) {
    const { data } = await this.client.patch(`/notifications/${id}/read`);
    return data;
  }

  async markAllNotificationsRead() {
    const { data } = await this.client.patch('/notifications/read-all');
    return data;
  }
}

export const api = new ApiClient();
