import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

interface AnalysisResult {
  file_id: string;
  name: string;
  file_type: string;
  suggested_category: string;
  summary: string;
  confidence: number;
}

interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
}

interface FileConfirmation {
  file_id: string;
  selected_category_id: string;
  selected_category_name: string;
  action: 'move' | 'copy';
}

export default function ConfirmScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const [results, setResults] = useState<AnalysisResult[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [confirmations, setConfirmations] = useState<Record<string, FileConfirmation>>({});
  const [organizing, setOrganizing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const leave = () => router.replace('/(tabs)/organize');
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  useEffect(() => {
    if (params.results) {
      try {
        const parsed = JSON.parse(params.results as string);
        setResults(parsed);
        
        // Initialize confirmations with suggested categories
        const initialConfirmations: Record<string, FileConfirmation> = {};
        parsed.forEach((result: AnalysisResult) => {
          initialConfirmations[result.file_id] = {
            file_id: result.file_id,
            selected_category_id: '',
            selected_category_name: result.suggested_category,
            action: 'move',
          };
        });
        setConfirmations(initialConfirmations);
      } catch (e) {
        console.error('Error parsing results:', e);
      }
    }
    fetchCategories();
  }, [params.results]);

  const fetchCategories = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/categories`);
      if (response.ok) {
        const data = await response.json();
        setCategories(data);
        
        // Update confirmations with category IDs
        setConfirmations((prev) => {
          const updated = { ...prev };
          Object.keys(updated).forEach((fileId) => {
            const cat = data.find(
              (c: Category) => c.name === updated[fileId].selected_category_name
            );
            if (cat) {
              updated[fileId].selected_category_id = cat.id;
            }
          });
          return updated;
        });
      }
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  const updateFileCategory = (fileId: string, category: Category) => {
    setConfirmations((prev) => ({
      ...prev,
      [fileId]: {
        ...prev[fileId],
        selected_category_id: category.id,
        selected_category_name: category.name,
      },
    }));
    setExpandedFile(null);
  };

  const toggleAction = (fileId: string) => {
    setConfirmations((prev) => ({
      ...prev,
      [fileId]: {
        ...prev[fileId],
        action: prev[fileId].action === 'move' ? 'copy' : 'move',
      },
    }));
  };

  const organizeFiles = async () => {
    if (organizing) return;
    setErrorMessage('');
    setOrganizing(true);

    try {
      const filesToOrganize = Object.values(confirmations).filter(
        (conf) => conf.selected_category_id
      );

      if (filesToOrganize.length === 0 || filesToOrganize.length !== results.length) {
        setErrorMessage('Select a category for every file.');
        setOrganizing(false);
        return;
      }

      const response = await fetch(`${BACKEND_URL}/api/organize/batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          files: filesToOrganize.map((conf) => ({
            file_id: conf.file_id,
            category_id: conf.selected_category_id,
            action: conf.action,
          })),
        }),
      });

      if (response.ok) {
        const result = await response.json();
        const successCount = result.results.filter((r: any) => r.success).length;
        
        if (successCount === filesToOrganize.length) {
          router.replace('/(tabs)');
        } else {
          const done = new Set(result.results.filter((r: any) => r.success).map((r: any) => r.file_id));
          setResults(prev => prev.filter(r => !done.has(r.file_id)));
          setConfirmations(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !done.has(id))));
          setErrorMessage('Some files failed. Retry the remaining files.');
        }
      } else {
        setErrorMessage('Organization failed (HTTP ' + response.status + ').');
      }
    } catch (error) {
      setErrorMessage('Connection interrupted. Retry to update the same records.');
    } finally {
      setOrganizing(false);
    }
  };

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

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.8) return '#10b981';
    if (confidence >= 0.5) return '#f59e0b';
    return '#ef4444';
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={leave}
          disabled={organizing}
        >
          <Ionicons name="arrow-back" size={24} color="#f1f5f9" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.title}>Review & Confirm</Text>
          <Text style={styles.subtitle}>
            {results.length} file(s) analyzed
          </Text>
        </View>
      </View>

      <ScrollView style={styles.scrollView}>
        {results.map((result) => (
          <View key={result.file_id} style={styles.fileCard}>
            {/* File Header */}
            <View style={styles.fileHeader}>
              <View
                style={[
                  styles.fileIcon,
                  { backgroundColor: getFileColor(result.file_type) + '20' },
                ]}
              >
                <Ionicons
                  name={getFileIcon(result.file_type) as any}
                  size={24}
                  color={getFileColor(result.file_type)}
                />
              </View>
              <View style={styles.fileInfo}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {result.name}
                </Text>
                <View style={styles.confidenceRow}>
                  <Text style={styles.typeLabel}>{result.file_type}</Text>
                  <View
                    style={[
                      styles.confidenceBadge,
                      { backgroundColor: getConfidenceColor(result.confidence) + '20' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.confidenceText,
                        { color: getConfidenceColor(result.confidence) },
                      ]}
                    >
                      {Math.round(result.confidence * 100)}% confidence
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* AI Summary */}
            {result.summary && (
              <View style={styles.summaryBox}>
                <Ionicons name="sparkles" size={16} color="#6366f1" />
                <Text style={styles.summaryText}>{result.summary}</Text>
              </View>
            )}

            {/* Category Selection */}
            <View style={styles.categorySection}>
              <Text style={styles.categoryLabel}>Category:</Text>
              <TouchableOpacity
                style={styles.categorySelector}
                onPress={() =>
                  setExpandedFile(
                    expandedFile === result.file_id ? null : result.file_id
                  )
                }
              >
                <Text style={styles.selectedCategory}>
                  {confirmations[result.file_id]?.selected_category_name ||
                    result.suggested_category}
                </Text>
                <Ionicons
                  name={expandedFile === result.file_id ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color="#94a3b8"
                />
              </TouchableOpacity>
            </View>

            {/* Category Dropdown */}
            {expandedFile === result.file_id && (
              <View style={styles.categoryDropdown}>
                {categories.map((category) => (
                  <TouchableOpacity
                    key={category.id}
                    style={[
                      styles.categoryOption,
                      confirmations[result.file_id]?.selected_category_id ===
                        category.id && styles.categoryOptionSelected,
                    ]}
                    onPress={() => updateFileCategory(result.file_id, category)}
                  >
                    <Ionicons
                      name={category.icon as any}
                      size={20}
                      color={category.color}
                    />
                    <Text style={styles.categoryOptionText}>{category.name}</Text>
                    {confirmations[result.file_id]?.selected_category_id ===
                      category.id && (
                      <Ionicons name="checkmark" size={20} color="#6366f1" />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Action Toggle */}
            <View style={styles.actionSection}>
              <Text style={styles.actionLabel}>Action:</Text>
              <View style={styles.actionToggle}>
                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    confirmations[result.file_id]?.action === 'move' &&
                      styles.actionButtonActive,
                  ]}
                  onPress={() =>
                    setConfirmations((prev) => ({
                      ...prev,
                      [result.file_id]: { ...prev[result.file_id], action: 'move' },
                    }))
                  }
                >
                  <Ionicons
                    name="arrow-forward"
                    size={16}
                    color={
                      confirmations[result.file_id]?.action === 'move'
                        ? '#fff'
                        : '#94a3b8'
                    }
                  />
                  <Text
                    style={[
                      styles.actionButtonText,
                      confirmations[result.file_id]?.action === 'move' &&
                        styles.actionButtonTextActive,
                    ]}
                  >
                    Move
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    confirmations[result.file_id]?.action === 'copy' &&
                      styles.actionButtonActive,
                  ]}
                  onPress={() =>
                    setConfirmations((prev) => ({
                      ...prev,
                      [result.file_id]: { ...prev[result.file_id], action: 'copy' },
                    }))
                  }
                >
                  <Ionicons
                    name="copy"
                    size={16}
                    color={
                      confirmations[result.file_id]?.action === 'copy'
                        ? '#fff'
                        : '#94a3b8'
                    }
                  />
                  <Text
                    style={[
                      styles.actionButtonText,
                      confirmations[result.file_id]?.action === 'copy' &&
                        styles.actionButtonTextActive,
                    ]}
                  >
                    Copy
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ))}
      </ScrollView>

      {!!errorMessage && <Text style={{color:'#fca5a5', paddingHorizontal:20}}>{errorMessage}</Text>}
      {/* Footer Actions */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.cancelButton}
          onPress={leave}
          disabled={organizing}
        >
          <Text style={styles.cancelButtonText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.confirmButton, organizing && styles.confirmButtonDisabled]}
          onPress={organizeFiles}
          disabled={organizing}
        >
          {organizing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark-circle" size={20} color="#fff" />
              <Text style={styles.confirmButtonText}>Confirm</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingTop: 10,
  },
  backButton: {
    padding: 8,
    marginRight: 12,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#f1f5f9',
  },
  subtitle: {
    fontSize: 14,
    color: '#94a3b8',
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 20,
  },
  fileCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  fileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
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
    fontSize: 16,
    fontWeight: '600',
    color: '#f1f5f9',
  },
  confidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  typeLabel: {
    fontSize: 12,
    color: '#94a3b8',
    textTransform: 'capitalize',
  },
  confidenceBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 8,
  },
  confidenceText: {
    fontSize: 11,
    fontWeight: '600',
  },
  summaryBox: {
    flexDirection: 'row',
    backgroundColor: '#0f172a',
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
  },
  summaryText: {
    flex: 1,
    fontSize: 13,
    color: '#94a3b8',
    marginLeft: 8,
    lineHeight: 20,
  },
  categorySection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
  },
  categoryLabel: {
    fontSize: 14,
    color: '#94a3b8',
    marginRight: 12,
  },
  categorySelector: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    borderRadius: 8,
    padding: 12,
  },
  selectedCategory: {
    fontSize: 14,
    fontWeight: '500',
    color: '#f1f5f9',
  },
  categoryDropdown: {
    backgroundColor: '#0f172a',
    borderRadius: 8,
    marginTop: 8,
    padding: 8,
  },
  categoryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
  },
  categoryOptionSelected: {
    backgroundColor: '#6366f1' + '20',
  },
  categoryOptionText: {
    flex: 1,
    fontSize: 14,
    color: '#f1f5f9',
    marginLeft: 12,
  },
  actionSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  actionLabel: {
    fontSize: 14,
    color: '#94a3b8',
    marginRight: 12,
  },
  actionToggle: {
    flexDirection: 'row',
    backgroundColor: '#0f172a',
    borderRadius: 8,
    padding: 4,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  actionButtonActive: {
    backgroundColor: '#6366f1',
  },
  actionButtonText: {
    fontSize: 14,
    color: '#94a3b8',
    marginLeft: 6,
  },
  actionButtonTextActive: {
    color: '#fff',
  },
  footer: {
    flexDirection: 'row',
    padding: 20,
    paddingBottom: 30,
    backgroundColor: '#0f172a',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  cancelButton: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#1e293b',
    alignItems: 'center',
    marginRight: 8,
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#94a3b8',
  },
  confirmButton: {
    flex: 2,
    flexDirection: 'row',
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#6366f1',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  confirmButtonDisabled: {
    opacity: 0.7,
  },
  confirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginLeft: 8,
  },
});
