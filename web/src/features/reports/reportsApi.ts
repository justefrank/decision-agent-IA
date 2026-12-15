import { api } from '@/api/client';
import type { components } from '@/api/schema';

export type ReportSummary = components['schemas']['ReportSummary'];
export type ReportDetail = components['schemas']['ReportDetail'];

export const reportsKey = ['reports'] as const;
export const reportKey = (id: string) => ['report', id] as const;

export const listReports = () => api<ReportSummary[]>('/reports');
export const getReport = (id: string) => api<ReportDetail>(`/reports/${id}`);
export const deleteReport = (id: string) => api<void>(`/reports/${id}`, { method: 'DELETE' });
