import axios from 'axios';
import { Platform } from 'react-native';

import { BACKEND_URL } from '../constants';
import { configureAuthHeader } from './auth';

export const firstGeneratedDocument = (row: any) => (row?.generated_documents || [])[0] || null;

const openBlob = (blob: Blob, fileName: string, disposition: 'inline' | 'download') => {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const url = window.URL.createObjectURL(blob);
  if (disposition === 'inline') {
    window.open(url, '_blank');
    setTimeout(() => window.URL.revokeObjectURL(url), 30000);
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

export const openGeneratedDocument = async (documentId: string, fileName = 'advice.pdf') => {
  await configureAuthHeader();
  const res = await axios.get(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/view`, { responseType: 'blob' });
  openBlob(res.data, fileName, 'inline');
};

export const downloadGeneratedDocument = async (documentId: string, fileName = 'advice.pdf') => {
  await configureAuthHeader();
  const res = await axios.get(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/download`, { responseType: 'blob' });
  openBlob(res.data, fileName, 'download');
};

export const emailGeneratedDocument = async (documentId: string) => {
  await configureAuthHeader();
  return axios.post(`${BACKEND_URL}/api/documents/${encodeURIComponent(documentId)}/email`);
};
