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

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

interface FileRecord {
  id: string;
  name: string;
  mime_type: string;
  size: number;
  file_type: string;
  summary: string;
  category_name: string;
  is_organized: boolean;
  organized_at: string;
  created_at: string;
}

export default function HistoryScreen() {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'organized' | 'pending'>('all');

  const fetchFiles = async () => {
    try {
      let url = `${BACKEND_URL}/api/files`;
      if (filter === 'organized') {
        url += '?organized=true';
      } else if (filter === 'pending') {
        url += '?organized=false';
      }

      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        setFiles(data);
      }
    } catch (error) {
      console.error('Error fetching files:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchFiles();
  }, [filter]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchFiles();
  }, [filter]);

  const getFileIcon = (fileType: string) => {
    switch (fileType) {
      case 'document': return 'document-text';
      case 'image': return 'image';
      case 'video': return 'videocam';
      case 'audio': return 'musical-notes';
      case 'archive': return 'archive';
      default: return 'document';
    }
  };

  const getFileColor = (fileType: string) => {
    switch (fileType) {
      case 'document': return '#3b82f6';
      case 'image': return '#10b981';
      case 'video': return '#f59e0b';
      case 'audio': return '#8b5cf6';
      case 'archive': return '#ef4444';
      default: return '#6b7280';
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#6366f1" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>History</Text>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterContainer}>
        {(['all', 'organized', 'pending'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[
              styles.filterTab,
              filter === tab && styles.filterTabActive,
            ]}
            onPress={() => setFilter(tab)}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === tab && styles.filterTabTextActive,
              ]}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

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
        {files.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="time-outline" size={64} color="#475569" />
            <Text style={styles.emptyTitle}>No files found</Text>
            <Text style={styles.emptySubtitle}>
              {filter === 'organized'
                ? 'No organized files yet'
                : filter === 'pending'
                ? 'No pending files'
                : 'Start organizing files to see them here'}
            </Text>
          </View>
        ) : (
          files.map((file) => (
            <View key={file.id} style={styles.fileCard}>
              <View
                style={[
                  styles.fileIcon,
                  { backgroundColor: getFileColor(file.file_type) + '20' },
                ]}
              >
                <Ionicons
                  name={getFileIcon(file.file_type) as any}
                  size={24}
                  color={getFileColor(file.file_type)}
                />
              </View>
              <View style={styles.fileInfo}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {file.name}
                </Text>
                <View style={styles.fileMeta}>
                  <Text style={styles.fileSize}>{formatSize(file.size)}</Text>
                  {file.is_organized && file.category_name && (
                    <>
                      <Text style={styles.separator}>•</Text>
                      <View style={styles.categoryBadge}>
                        <Ionicons name="folder" size={12} color="#6366f1" />
                        <Text style={styles.categoryText}>
                          {file.category_name}
                        </Text>
                      </View>
                    </>
                  )}
                </View>
                {file.summary && (
                  <Text style={styles.summary} numberOfLines={2}>
                    {file.summary}
                  </Text>
                )}
              </View>
              <View style={styles.statusContainer}>
                {file.is_organized ? (
                  <View style={styles.organizedBadge}>
                    <Ionicons name="checkmark" size={14} color="#10b981" />
                  </View>
                ) : (
                  <View style={styles.pendingBadge}>
                    <Ionicons name="hourglass" size={14} color="#f59e0b" />
                  </View>
                )}
                <Text style={styles.dateText}>
                  {formatDate(file.organized_at || file.created_at)}
                </Text>
              </View>
            </View>
          ))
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
  header: {
    padding: 20,
    paddingTop: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#f1f5f9',
  },
  filterContainer: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  filterTab: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    marginRight: 8,
    backgroundColor: '#1e293b',
  },
  filterTabActive: {
    backgroundColor: '#6366f1',
  },
  filterTabText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#94a3b8',
  },
  filterTabTextActive: {
    color: '#fff',
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 20,
  },
  fileCard: {
    flexDirection: 'row',
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  fileIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fileInfo: {
    flex: 1,
    marginLeft: 12,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#f1f5f9',
  },
  fileMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  fileSize: {
    fontSize: 12,
    color: '#94a3b8',
  },
  separator: {
    fontSize: 12,
    color: '#64748b',
    marginHorizontal: 6,
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryText: {
    fontSize: 12,
    color: '#6366f1',
    marginLeft: 4,
  },
  summary: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 4,
    lineHeight: 18,
  },
  statusContainer: {
    alignItems: 'flex-end',
  },
  organizedBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#10b981' + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pendingBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#f59e0b' + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateText: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 4,
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
    marginTop: 40,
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
  },
});
