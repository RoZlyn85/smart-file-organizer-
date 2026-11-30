import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

interface Stats {
  total_files: number;
  organized_files: number;
  pending_files: number;
  by_category: Record<string, number>;
  by_type: Record<string, number>;
}

export default function HomeScreen() {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchStats = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/stats`);
      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (error) {
      console.error('Error fetching stats:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchStats();
  }, []);

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'document': return 'document-text';
      case 'image': return 'image';
      case 'video': return 'videocam';
      case 'audio': return 'musical-notes';
      case 'archive': return 'archive';
      default: return 'document';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'document': return '#3b82f6';
      case 'image': return '#10b981';
      case 'video': return '#f59e0b';
      case 'audio': return '#8b5cf6';
      case 'archive': return '#ef4444';
      default: return '#6b7280';
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#6366f1" />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#6366f1"
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Smart File Organizer</Text>
          <Text style={styles.subtitle}>AI-powered file organization</Text>
        </View>

        {/* Quick Action */}
        <TouchableOpacity
          style={styles.mainActionButton}
          onPress={() => router.push('/organize')}
          activeOpacity={0.8}
        >
          <View style={styles.mainActionContent}>
            <View style={styles.mainActionIcon}>
              <Ionicons name="add-circle" size={40} color="#fff" />
            </View>
            <View style={styles.mainActionText}>
              <Text style={styles.mainActionTitle}>Organize Files</Text>
              <Text style={styles.mainActionSubtitle}>Select files to analyze and organize</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#fff" />
        </TouchableOpacity>

        {/* Stats Cards */}
        <View style={styles.statsContainer}>
          <View style={[styles.statCard, { backgroundColor: '#1e40af' }]}>
            <Ionicons name="documents" size={28} color="#93c5fd" />
            <Text style={styles.statNumber}>{stats?.total_files || 0}</Text>
            <Text style={styles.statLabel}>Total Files</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#166534' }]}>
            <Ionicons name="checkmark-circle" size={28} color="#86efac" />
            <Text style={styles.statNumber}>{stats?.organized_files || 0}</Text>
            <Text style={styles.statLabel}>Organized</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#9a3412' }]}>
            <Ionicons name="hourglass" size={28} color="#fdba74" />
            <Text style={styles.statNumber}>{stats?.pending_files || 0}</Text>
            <Text style={styles.statLabel}>Pending</Text>
          </View>
        </View>

        {/* Files by Type */}
        {stats?.by_type && Object.keys(stats.by_type).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Files by Type</Text>
            <View style={styles.typeGrid}>
              {Object.entries(stats.by_type).map(([type, count]) => (
                <View key={type} style={styles.typeCard}>
                  <View style={[styles.typeIcon, { backgroundColor: getTypeColor(type) + '20' }]}>
                    <Ionicons name={getTypeIcon(type) as any} size={24} color={getTypeColor(type)} />
                  </View>
                  <Text style={styles.typeCount}>{count}</Text>
                  <Text style={styles.typeLabel}>{type}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Files by Category */}
        {stats?.by_category && Object.keys(stats.by_category).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Organized by Category</Text>
            {Object.entries(stats.by_category).map(([category, count]) => (
              <View key={category} style={styles.categoryRow}>
                <View style={styles.categoryInfo}>
                  <Ionicons name="folder" size={20} color="#6366f1" />
                  <Text style={styles.categoryName}>{category}</Text>
                </View>
                <Text style={styles.categoryCount}>{count} files</Text>
              </View>
            ))}
          </View>
        )}

        {/* Empty State */}
        {(!stats || stats.total_files === 0) && (
          <View style={styles.emptyState}>
            <Ionicons name="folder-open-outline" size={64} color="#475569" />
            <Text style={styles.emptyTitle}>No files organized yet</Text>
            <Text style={styles.emptySubtitle}>
              Tap the button above to start organizing your files with AI
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#94a3b8',
    marginTop: 12,
    fontSize: 16,
  },
  scrollView: {
    flex: 1,
  },
  header: {
    padding: 20,
    paddingTop: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#f1f5f9',
  },
  subtitle: {
    fontSize: 16,
    color: '#94a3b8',
    marginTop: 4,
  },
  mainActionButton: {
    backgroundColor: '#6366f1',
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  mainActionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  mainActionIcon: {
    marginRight: 16,
  },
  mainActionText: {
    flex: 1,
  },
  mainActionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  mainActionSubtitle: {
    fontSize: 14,
    color: '#c7d2fe',
    marginTop: 2,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginTop: 20,
  },
  statCard: {
    flex: 1,
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 4,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 8,
  },
  statLabel: {
    fontSize: 12,
    color: '#fff',
    opacity: 0.8,
    marginTop: 4,
  },
  section: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#f1f5f9',
    marginBottom: 16,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
  },
  typeCard: {
    width: '30%',
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 16,
    margin: 6,
    alignItems: 'center',
  },
  typeIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeCount: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#f1f5f9',
    marginTop: 8,
  },
  typeLabel: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 4,
    textTransform: 'capitalize',
  },
  categoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
  },
  categoryInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryName: {
    fontSize: 16,
    color: '#f1f5f9',
    marginLeft: 12,
  },
  categoryCount: {
    fontSize: 14,
    color: '#94a3b8',
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#f1f5f9',
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 22,
  },
});
