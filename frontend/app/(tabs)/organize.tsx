import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useRouter } from 'expo-router';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

import { getAIConfig } from '../../ai-config';

interface SelectedFile {
  name: string;
  uri: string;
  mimeType: string;
  size: number;
}

interface AnalysisResult {
  file_id: string;
  name: string;
  file_type: string;
  suggested_category: string;
  summary: string;
  confidence: number;
}

export default function OrganizeScreen() {
  const router = useRouter();
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [pauseMessage, setPauseMessage] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [currentFile, setCurrentFile] = useState<string>('');
  const [results, setResults] = useState<AnalysisResult[]>([]);
  const progress = React.useRef(new Map<string, {parts:string[], next:number, summaries:string[]}>());
  const pickFiles = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!result.canceled && result.assets) {
        const files: SelectedFile[] = result.assets.map((asset) => ({
          name: asset.name,
          uri: asset.uri,
          mimeType: asset.mimeType || 'application/octet-stream',
          size: asset.size || 0,
        }));
        progress.current.clear();
        setSelectedFiles(files);
        setResults([]);
        setPauseMessage('');
      }
    } catch (error) {
      console.error('Error picking files:', error);
      Alert.alert('Error', 'Failed to pick files. Please try again.');
    }
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const readTextContent = async (uri: string) => {
    if (Platform.OS === 'web') return (await (await fetch(uri)).text());
    return (await FileSystem.readAsStringAsync(uri));
  };

  const analyzeFiles = async () => {
    if (selectedFiles.length === 0) {
      Alert.alert('No Files', 'Please select files to analyze.');
      return;
    }

    setPauseMessage('');
    setAnalyzing(true);
    const analysisResults: AnalysisResult[] = [...results];

    try {
      for (const file of selectedFiles) {
        setCurrentFile(file.name);
        
        let contentText: string | null = null;
        if (file.mimeType.startsWith('text/') || /\.(txt|md|csv|log|json|xml)$/i.test(file.name)) {
          try {
            contentText = await readTextContent(file.uri);
          } catch {
            analysisResults.push({file_id:'', name:file.name, file_type:'unknown', suggested_category:'Other', summary:'Unreadable file; skipped', confidence:0});
            setResults([...analysisResults]);
            setSelectedFiles(prev => prev.slice(1));
            continue;
          }
        }
        const request = async (endpoint:string, text:string|null) => fetch(`${BACKEND_URL}/api/${endpoint}`, {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({name:file.name,mime_type:file.mimeType,size:file.size,original_path:file.name,content_text:text,...getAIConfig()})
        });
        const checked = async (response:Response) => {
          if (!response.ok) {
            const e = await response.json().catch(()=>({}));
            throw new Error((typeof e.detail==='string'?e.detail:'HTTP '+response.status) + (response.headers.get('Retry-After')?' Retry after '+response.headers.get('Retry-After')+' seconds.':''));
          }
          return response.json();
        };
        if (contentText && contentText.length > 12000) {
          let job = progress.current.get(file.uri);
          if (!job) {
            const chars = Array.from(contentText);
            const parts:string[] = [];
            for(let i=0;i<chars.length;i+=12000) parts.push(chars.slice(i,i+12000).join(''));
            job={parts,next:0,summaries:[]};
            progress.current.set(file.uri,job);
          }
          while(job.next < job.parts.length) {
            setCurrentFile(file.name+' ('+(job.next+1)+'/'+job.parts.length+')');
            const part = await checked(await request('summarize-chunk',job.parts[job.next]));
            job.summaries.push(part.summary);
            job.next++;
          }
          while(job.summaries.join('\n').length > 12000) {
            const group:string[] = [];
            let length=0;
            for(const s of job.summaries) {if(group.length && length+s.length+1>12000) break; group.push(s); length+=s.length+1;}
            if(group.length<2) throw new Error('Summary exceeds synthesis limit');
            const reduced=await checked(await request('summarize-chunk',group.join('\n')));
            job.summaries.splice(0,group.length,reduced.summary);
          }
          contentText=job.summaries.join('\n');
        }
        const response = await fetch(`${BACKEND_URL}/api/analyze`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: file.name,
            mime_type: file.mimeType,
            size: file.size,
            original_path: file.name,
            content_text: contentText,
            ...getAIConfig(),
          }),
        });

        if (response.ok) {
          const result = await response.json();
          progress.current.delete(file.uri);
          analysisResults.push(result);
          setResults([...analysisResults]);
          setSelectedFiles(prev => prev.slice(1));
        } else {
          const error = await response.json().catch(() => ({}));
          const wait = response.headers.get('Retry-After');
          setCurrentFile('');
          setPauseMessage((typeof error.detail === 'string' ? error.detail : 'Analysis paused (HTTP ' + response.status + ')') + (wait ? ' Retry after ' + wait + ' seconds.' : ''));
          return;
        }
      }

      setResults(analysisResults);
      setCurrentFile('');

      // Navigate to confirmation screen with results
      if (analysisResults.length > 0) {
        router.push({
          pathname: '/confirm',
          params: { results: JSON.stringify(analysisResults.filter(item => item.file_id)) },
        });
      }
    } catch (error) {
      console.error('Error analyzing files:', error);
      setPauseMessage(error instanceof Error ? error.message + ' Queue paused.' : 'Connection interrupted; queue paused.');
    } finally {
      setAnalyzing(false);
      setCurrentFile('');
    }
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'videocam';
    if (mimeType.startsWith('audio/')) return 'musical-notes';
    if (mimeType.includes('pdf')) return 'document-text';
    if (mimeType.includes('zip') || mimeType.includes('rar')) return 'archive';
    return 'document';
  };

  const getFileColor = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return '#10b981';
    if (mimeType.startsWith('video/')) return '#f59e0b';
    if (mimeType.startsWith('audio/')) return '#8b5cf6';
    if (mimeType.includes('pdf')) return '#ef4444';
    return '#3b82f6';
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <SafeAreaView style={styles.container} edges={['top','left','right']}>
      <View style={styles.header}>
        <Text style={styles.title}>Organize Files</Text>
        <Text style={styles.subtitle}>Select files to analyze with AI</Text>
      </View>

      <ScrollView style={styles.scrollView}>
        {/* File Picker Button */}
        <TouchableOpacity
          style={styles.pickerButton}
          onPress={pickFiles}
          disabled={analyzing || results.length > 0}
          activeOpacity={0.8}
        >
          <View style={styles.pickerIcon}>
            <Ionicons name="cloud-upload" size={40} color="#6366f1" />
          </View>
          <Text style={styles.pickerTitle}>Select Files</Text>
          <Text style={styles.pickerSubtitle}>Tap to browse your device</Text>
        </TouchableOpacity>

        {/* Selected Files List */}
        {selectedFiles.length > 0 && (
          <View style={styles.filesSection}>
            <View style={styles.filesSectionHeader}>
              <Text style={styles.filesSectionTitle}>
                Selected Files ({selectedFiles.length})
              </Text>
              <TouchableOpacity disabled={analyzing}
              onPress={() => { setSelectedFiles([]); setResults([]); setPauseMessage(''); }}>  
                <Text style={styles.clearButton}>Clear All</Text>
              </TouchableOpacity>
            </View>

            {selectedFiles.map((file, index) => (
              <View key={index} style={styles.fileItem}>
                <View
                  style={[
                    styles.fileIcon,
                    { backgroundColor: getFileColor(file.mimeType) + '20' },
                  ]}
                >
                  <Ionicons
                    name={getFileIcon(file.mimeType) as any}
                    size={24}
                    color={getFileColor(file.mimeType)}
                  />
                </View>
                <View style={styles.fileInfo}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {file.name}
                  </Text>
                  <Text style={styles.fileSize}>{formatSize(file.size)}</Text>
                </View>
                <TouchableOpacity
                  style={styles.removeButton}
                  disabled={analyzing}
                  onPress={() => removeFile(index)}
                >
                  <Ionicons name="close-circle" size={24} color="#ef4444" />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Info Card */}
        <View style={styles.infoCard}>
          <Ionicons name="information-circle" size={24} color="#6366f1" />
          <View style={styles.infoContent}>
            <Text style={styles.infoTitle}>How it works</Text>
            <Text style={styles.infoText}>
              1. Select files from your device{"\n"}
              2. Text files are read directly{"\n"}
              3. AI summarizes content and suggests categories{"\n"}
              4. Review and confirm before organizing
            </Text>
          </View>
        </View>

      </ScrollView>


      {/* Analyze Button */}
      {selectedFiles.length > 0 && (
        <View style={styles.footer}>
          {pauseMessage ? <ScrollView style={{maxHeight:100}}><Text selectable style={{color:"#fbbf24", paddingBottom:12}}>{pauseMessage} Completed: {results.length}. Pending: {selectedFiles.length}.</Text></ScrollView> : null}
          <TouchableOpacity
            style={[styles.analyzeButton, analyzing && styles.analyzeButtonDisabled]}
            onPress={analyzeFiles}
            disabled={analyzing}
            activeOpacity={0.8}
          >
            {analyzing ? (
              <View style={styles.analyzeButtonContent}>
                <ActivityIndicator color="#fff" style={{ marginRight: 8 }} />
                <View>
                  <Text style={styles.analyzeButtonText}>Analyzing...</Text>
                  {currentFile ? (
                    <Text style={styles.currentFileText} numberOfLines={1}>
                      {currentFile}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <>
                <Ionicons name="sparkles" size={20} color="#fff" />
                <Text style={styles.analyzeButtonText}>
                  {results.length ? 'Resume' : 'Analyze'} {selectedFiles.length} File{selectedFiles.length > 1 ? 's' : ''}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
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
  scrollView: {
    flex: 1,
    paddingHorizontal: 20,
  },
  pickerButton: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#334155',
    borderStyle: 'dashed',
  },
  pickerIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#6366f1' + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  pickerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#f1f5f9',
  },
  pickerSubtitle: {
    fontSize: 14,
    color: '#94a3b8',
    marginTop: 4,
  },
  filesSection: {
    marginTop: 24,
  },
  filesSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  filesSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#f1f5f9',
  },
  clearButton: {
    fontSize: 14,
    color: '#ef4444',
  },
  fileItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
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
    fontWeight: '500',
    color: '#f1f5f9',
  },
  fileSize: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 2,
  },
  removeButton: {
    padding: 4,
  },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#1e293b',
    borderRadius: 12,
    padding: 16,
    marginTop: 24,
    marginBottom: 16,
  },
  infoContent: {
    flex: 1,
    marginLeft: 12,
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#f1f5f9',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 13,
    color: '#94a3b8',
    lineHeight: 20,
  },
  footer: {
    flexShrink: 0,
    backgroundColor: '#0f172a',
    padding: 20,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  analyzeButton: {
    backgroundColor: '#6366f1',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  analyzeButtonDisabled: {
    opacity: 0.7,
  },
  analyzeButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginLeft: 8,
  },
  analyzeButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentFileText: {
    fontSize: 12,
    color: '#c7d2fe',
    marginTop: 2,
    maxWidth: 200,
  },
  whisperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1e293b',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    marginBottom: 100,
  },
  whisperText: {
    fontSize: 13,
    color: '#94a3b8',
    marginLeft: 8,
  },
});
