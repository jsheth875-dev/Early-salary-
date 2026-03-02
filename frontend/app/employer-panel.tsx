import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  salary_range: string;
  job_type: string;
  description: string;
  requirements: string[];
  status: string;
  applicants_count: number;
  created_at: string;
}

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

export default function EmployerPanel() {
  const [user, setUser] = useState<User | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showJobModal, setShowJobModal] = useState(false);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [showApplicantsModal, setShowApplicantsModal] = useState(false);
  const [applicants, setApplicants] = useState<any[]>([]);
  
  // Job form state
  const [jobTitle, setJobTitle] = useState('');
  const [jobCompany, setJobCompany] = useState('');
  const [jobLocation, setJobLocation] = useState('');
  const [jobSalary, setJobSalary] = useState('');
  const [jobType, setJobType] = useState('full-time');
  const [jobDescription, setJobDescription] = useState('');
  const [jobRequirements, setJobRequirements] = useState('');

  useEffect(() => {
    loadUserAndJobs();
  }, []);

  const loadUserAndJobs = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsedUser = JSON.parse(userData);
        setUser(parsedUser);
        await fetchJobs(parsedUser.id);
      }
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchJobs = async (employerId: string) => {
    try {
      const response = await axios.get(`${BACKEND_URL}/api/jobs/employer/${employerId}`);
      setJobs(response.data.jobs || []);
    } catch (error) {
      console.error('Error fetching jobs:', error);
    }
  };

  const handleCreateJob = async () => {
    if (!jobTitle || !jobCompany || !jobLocation || !jobSalary || !jobDescription) {
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }

    try {
      const response = await axios.post(`${BACKEND_URL}/api/jobs?employer_id=${user?.id}`, {
        title: jobTitle,
        company: jobCompany,
        location: jobLocation,
        salary_range: jobSalary,
        job_type: jobType,
        description: jobDescription,
        requirements: jobRequirements.split(',').map(r => r.trim()).filter(r => r),
      });

      if (response.data.success) {
        setShowJobModal(false);
        clearJobForm();
        fetchJobs(user!.id);
        Alert.alert('Success', 'Job posted successfully!');
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to create job');
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      await axios.delete(`${BACKEND_URL}/api/jobs/${jobId}`);
      fetchJobs(user!.id);
      Alert.alert('Success', 'Job deleted successfully');
    } catch (error) {
      Alert.alert('Error', 'Failed to delete job');
    }
  };

  const viewApplicants = async (job: Job) => {
    setSelectedJob(job);
    try {
      const response = await axios.get(`${BACKEND_URL}/api/jobs/${job.id}/applicants`);
      setApplicants(response.data.applicants || []);
      setShowApplicantsModal(true);
    } catch (error) {
      Alert.alert('Error', 'Failed to load applicants');
    }
  };

  const updateApplicationStatus = async (appId: string, status: string) => {
    try {
      await axios.put(`${BACKEND_URL}/api/applications/${appId}/status?status=${status}`);
      if (selectedJob) {
        const response = await axios.get(`${BACKEND_URL}/api/jobs/${selectedJob.id}/applicants`);
        setApplicants(response.data.applicants || []);
      }
      Alert.alert('Success', `Application ${status}`);
    } catch (error) {
      Alert.alert('Error', 'Failed to update status');
    }
  };

  const clearJobForm = () => {
    setJobTitle('');
    setJobCompany('');
    setJobLocation('');
    setJobSalary('');
    setJobType('full-time');
    setJobDescription('');
    setJobRequirements('');
  };

  const onRefresh = async () => {
    setRefreshing(true);
    if (user) await fetchJobs(user.id);
    setRefreshing(false);
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1a1a1a" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Employer Panel</Text>
        <TouchableOpacity onPress={() => setShowJobModal(true)}>
          <Ionicons name="add-circle" size={28} color="#1a1a1a" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Stats */}
        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <MaterialCommunityIcons name="briefcase" size={28} color="#3b82f6" />
            <Text style={styles.statNumber}>{jobs.length}</Text>
            <Text style={styles.statLabel}>Active Jobs</Text>
          </View>
          <View style={styles.statCard}>
            <MaterialCommunityIcons name="account-group" size={28} color="#22c55e" />
            <Text style={styles.statNumber}>
              {jobs.reduce((acc, job) => acc + (job.applicants_count || 0), 0)}
            </Text>
            <Text style={styles.statLabel}>Total Applicants</Text>
          </View>
        </View>

        {/* Job Listings */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Your Job Listings</Text>
          {jobs.length === 0 ? (
            <View style={styles.emptyState}>
              <MaterialCommunityIcons name="briefcase-outline" size={48} color="#94a3b8" />
              <Text style={styles.emptyText}>No jobs posted yet</Text>
              <TouchableOpacity style={styles.createButton} onPress={() => setShowJobModal(true)}>
                <Text style={styles.createButtonText}>Post Your First Job</Text>
              </TouchableOpacity>
            </View>
          ) : (
            jobs.map((job) => (
              <View key={job.id} style={styles.jobCard}>
                <View style={styles.jobHeader}>
                  <View style={styles.jobInfo}>
                    <Text style={styles.jobTitle}>{job.title}</Text>
                    <Text style={styles.jobCompany}>{job.company}</Text>
                    <View style={styles.jobMeta}>
                      <Ionicons name="location-outline" size={14} color="#64748b" />
                      <Text style={styles.jobMetaText}>{job.location}</Text>
                      <Text style={styles.jobMetaDot}>•</Text>
                      <Text style={styles.jobMetaText}>{job.salary_range}</Text>
                    </View>
                  </View>
                  <View style={[styles.statusBadge, job.status === 'active' ? styles.statusActive : styles.statusInactive]}>
                    <Text style={styles.statusText}>{job.status}</Text>
                  </View>
                </View>
                <View style={styles.jobActions}>
                  <TouchableOpacity style={styles.actionButton} onPress={() => viewApplicants(job)}>
                    <Ionicons name="people" size={18} color="#3b82f6" />
                    <Text style={styles.actionButtonText}>{job.applicants_count || 0} Applicants</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.actionButton} onPress={() => handleDeleteJob(job.id)}>
                    <Ionicons name="trash-outline" size={18} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Create Job Modal */}
      <Modal visible={showJobModal} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowJobModal(false)}>
              <Ionicons name="close" size={24} color="#0f172a" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Post New Job</Text>
            <TouchableOpacity onPress={handleCreateJob}>
              <Text style={styles.postButton}>Post</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.modalContent}>
            <Text style={styles.inputLabel}>Job Title *</Text>
            <TextInput style={styles.input} value={jobTitle} onChangeText={setJobTitle} placeholder="e.g., Senior Software Engineer" />
            
            <Text style={styles.inputLabel}>Company *</Text>
            <TextInput style={styles.input} value={jobCompany} onChangeText={setJobCompany} placeholder="Company name" />
            
            <Text style={styles.inputLabel}>Location *</Text>
            <TextInput style={styles.input} value={jobLocation} onChangeText={setJobLocation} placeholder="e.g., Bangalore, Karnataka" />
            
            <Text style={styles.inputLabel}>Salary Range *</Text>
            <TextInput style={styles.input} value={jobSalary} onChangeText={setJobSalary} placeholder="e.g., ₹15-25 LPA" />
            
            <Text style={styles.inputLabel}>Job Type</Text>
            <View style={styles.typeSelector}>
              {['full-time', 'part-time', 'contract'].map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[styles.typeOption, jobType === type && styles.typeOptionSelected]}
                  onPress={() => setJobType(type)}
                >
                  <Text style={[styles.typeOptionText, jobType === type && styles.typeOptionTextSelected]}>
                    {type}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            
            <Text style={styles.inputLabel}>Description *</Text>
            <TextInput style={[styles.input, styles.textArea]} value={jobDescription} onChangeText={setJobDescription} placeholder="Job description..." multiline numberOfLines={4} />
            
            <Text style={styles.inputLabel}>Requirements (comma separated)</Text>
            <TextInput style={styles.input} value={jobRequirements} onChangeText={setJobRequirements} placeholder="e.g., 5+ years experience, React, Node.js" />
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Applicants Modal */}
      <Modal visible={showApplicantsModal} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowApplicantsModal(false)}>
              <Ionicons name="close" size={24} color="#0f172a" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Applicants</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView style={styles.modalContent}>
            {applicants.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>No applicants yet</Text>
              </View>
            ) : (
              applicants.map((app) => (
                <View key={app.id} style={styles.applicantCard}>
                  <View style={styles.applicantInfo}>
                    <Text style={styles.applicantName}>{app.applicant_name}</Text>
                    <Text style={styles.applicantEmail}>{app.applicant_email}</Text>
                    <Text style={styles.applicantPhone}>{app.applicant_phone}</Text>
                  </View>
                  <View style={[styles.statusBadge, 
                    app.status === 'hired' ? styles.statusActive : 
                    app.status === 'rejected' ? styles.statusInactive : styles.statusPending
                  ]}>
                    <Text style={styles.statusText}>{app.status}</Text>
                  </View>
                  <View style={styles.applicantActions}>
                    <TouchableOpacity style={styles.smallButton} onPress={() => updateApplicationStatus(app.id, 'shortlisted')}>
                      <Text style={styles.smallButtonText}>Shortlist</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.smallButton, styles.hireButton]} onPress={() => updateApplicationStatus(app.id, 'hired')}>
                      <Text style={[styles.smallButtonText, styles.hireButtonText]}>Hire</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.smallButton, styles.rejectButton]} onPress={() => updateApplicationStatus(app.id, 'rejected')}>
                      <Text style={[styles.smallButtonText, styles.rejectButtonText]}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fafafa' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  statsContainer: { flexDirection: 'row', padding: 20, gap: 12 },
  statCard: { flex: 1, backgroundColor: '#fff', borderRadius: 16, padding: 20, alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  statNumber: { fontSize: 28, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 13, color: '#64748b', marginTop: 4 },
  section: { padding: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a', marginBottom: 16 },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 15, color: '#64748b', marginTop: 12 },
  createButton: { backgroundColor: '#1a1a1a', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8, marginTop: 16 },
  createButtonText: { color: '#fff', fontWeight: '600' },
  jobCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: '#e5e7eb' },
  jobHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  jobInfo: { flex: 1 },
  jobTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  jobCompany: { fontSize: 14, color: '#64748b', marginTop: 2 },
  jobMeta: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 4 },
  jobMetaText: { fontSize: 13, color: '#64748b' },
  jobMetaDot: { color: '#64748b' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusActive: { backgroundColor: '#dcfce7' },
  statusInactive: { backgroundColor: '#fee2e2' },
  statusPending: { backgroundColor: '#fef3c7' },
  statusText: { fontSize: 12, fontWeight: '600', color: '#0f172a' },
  jobActions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionButtonText: { fontSize: 14, color: '#3b82f6', fontWeight: '500' },
  modalContainer: { flex: 1, backgroundColor: '#fff' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  postButton: { fontSize: 16, fontWeight: '600', color: '#3b82f6' },
  modalContent: { flex: 1, padding: 20 },
  inputLabel: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginBottom: 8, marginTop: 16 },
  input: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 14, fontSize: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  typeSelector: { flexDirection: 'row', gap: 10 },
  typeOption: { flex: 1, paddingVertical: 12, borderRadius: 8, backgroundColor: '#f8fafc', alignItems: 'center', borderWidth: 1, borderColor: '#e5e7eb' },
  typeOptionSelected: { backgroundColor: '#1a1a1a', borderColor: '#1a1a1a' },
  typeOptionText: { fontSize: 14, color: '#64748b' },
  typeOptionTextSelected: { color: '#fff', fontWeight: '600' },
  applicantCard: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 16, marginBottom: 12 },
  applicantInfo: { marginBottom: 12 },
  applicantName: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  applicantEmail: { fontSize: 14, color: '#64748b', marginTop: 2 },
  applicantPhone: { fontSize: 14, color: '#64748b' },
  applicantActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  smallButton: { flex: 1, paddingVertical: 8, borderRadius: 6, backgroundColor: '#e5e7eb', alignItems: 'center' },
  smallButtonText: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  hireButton: { backgroundColor: '#dcfce7' },
  hireButtonText: { color: '#16a34a' },
  rejectButton: { backgroundColor: '#fee2e2' },
  rejectButtonText: { color: '#dc2626' },
});
