import React, { useState, useEffect } from 'react';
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
import * as FileSystem from 'expo-file-system';
import { useRouter } from 'expo-router';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

// Whisper transcription - only import on native platforms
let useSpeechToText: any = null;
let AudioContext: any = null;

// Try to import Whisper libraries (will fail on web)
if (Platform.OS !== 'web') {
  try {
    const executorch = require('react-native-executorch');
    const audioApi = require('react-native-audio-api');
    useSpeechToText = executorch.useSpeechToText;
    AudioContext = audioApi.AudioContext;
  } catch (e) {
    console.log('Whisper libraries not available:', e);
  }
}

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
  const [analyzing, setAnalyzing] = useState(false);
  const [currentFile, setCurrentFile] = useState<string>('');
  const [results, setResults] = useState<AnalysisResult[]>([]);
  const [whisperReady, setWhisperReady] = useState(false);

  // Initialize Whisper if available
  useEffect(() => {
    if (useSpeechToText && Platform.OS !== 'web') {
      // Whisper will be initialized when needed
      setWhisperReady(true);
    }
  }, []);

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
        setSelectedFiles(files);
        setResults([]);
      }
    } catch (error) {
      console.error('Error picking files:', error);
      Alert.alert('Error', 'Failed to pick files. Please try again.');
    }
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Transcribe audio file using Whisper (on-device)
  const transcribeAudio = async (uri: string): Promise<string | null> => {
    if (!useSpeechToText || !AudioContext || Platform.OS === 'web') {
      console.log('Whisper not available on this platform');
      return null;
    }

    try {
      // Create audio context at 16kHz (Whisper requirement)
      const audioContext = new AudioContext({ sampleRate: 16000 });
      
      // Decode the audio file
      const audioBuffer = await audioContext.decodeAudioDataSource(uri);
      if (!audioBuffer) {
        console.log('Could not decode audio');
        return null;
      }

      // Get waveform data
      const waveform = Array.from(audioBuffer.getChannelData(0));

      // Initialize Whisper and transcribe
      const whisper = useSpeechToText({ modelName: 'whisper' });
      const transcription = await whisper.transcribe(waveform);
      
      return transcription || null;
    } catch (error) {
      console.error('Whisper transcription error:', error);
      return null;
    }
  };

  // Read text file content
  const readTextContent = async (uri: string, mimeType: string): Promise<string | null> => {
    try {
      // For plain text files, read as UTF-8
      if (mimeType.includes('text/plain') || mimeType.includes('text/') || 
          uri.endsWith('.txt') || uri.endsWith('.md') || uri.endsWith('.csv')) {
        const content = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        return content;
      }
      return null;
    } catch (error) {
      console.error('Error reading text file:', error);
      return null;
    }
  };

  const analyzeFiles = async () => {
    if (selectedFiles.length === 0) {
      Alert.alert('No Files', 'Please select files to analyze.');
      return;
    }

    setAnalyzing(true);
    const analysisResults: AnalysisResult[] = [];

    try {
      for (const file of selectedFiles) {
        setCurrentFile(file.name);
        
        let contentText: string | null = null;
        let contentBase64: string | null = null;

        // Determine file type and extract content accordingly
        const isAudio = file.mimeType.startsWith('audio/') || 
                       file.mimeType === 'video/mp4' || // Often audio in .mp4
                       file.name.match(/\.(mp3|aac|wav|m4a|ogg|flac)$/i);
        
        const isTextFile = file.mimeType.includes('text/') ||
                          file.name.match(/\.(txt|md|csv|log|json|xml)$/i);

        if (isAudio && whisperReady) {
          // Transcribe audio using on-device Whisper
          setCurrentFile(`Transcribing: ${file.name}`);
          contentText = await transcribeAudio(file.uri);
        } else if (isTextFile) {
          // Read text file content directly
          contentText = await readTextContent(file.uri, file.mimeType);
        } else if (file.mimeType.includes('pdf') || file.mimeType.includes('document')) {
          // For PDFs and documents, try base64 (Claude can sometimes extract text)
          try {
            const content = await FileSystem.readAsStringAsync(file.uri, {
              encoding: FileSystem.EncodingType.Base64,
            });
            contentBase64 = content.substring(0, 15000);
          } catch (e) {
            console.log('Could not read document:', e);
          }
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
            original_path: file.uri,
            content_text: contentText,
            content_base64: contentBase64,
          }),
        });

        if (response.ok) {
          const result = await response.json();
          analysisResults.push(result);
        } else {
          console.error('Analysis failed for:', file.name);
          analysisResults.push({
            file_id: '',
            name: file.name,
            file_type: 'unknown',
            suggested_category: 'Other',
            summary: 'Analysis failed',
            confidence: 0,
          });
        }
      }

      setResults(analysisResults);
      setCurrentFile('');

      // Navigate to confirmation screen with results
      if (analysisResults.length > 0) {
        router.push({
          pathname: '/confirm',
          params: { results: JSON.stringify(analysisResults) },
        });
      }
    } catch (error) {
      console.error('Error analyzing files:', error);
      Alert.alert('Error', 'Failed to analyze files. Please check your connection and try again.');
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
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Organize Files</Text>
        <Text style={styles.subtitle}>Select files to analyze with AI</Text>
      </View>

      <ScrollView style={styles.scrollView}>
        {/* File Picker Button */}
        <TouchableOpacity
          style={styles.pickerButton}
          onPress={pickFiles}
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
              <TouchableOpacity onPress={() => setSelectedFiles([])}>  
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
              3. Audio files are transcribed on-device (Whisper){"\n"}
              4. AI summarizes content and suggests categories{"\n"}
              5. Review and confirm before organizing
            </Text>
          </View>
        </View>

        {/* Whisper Status */}
        {Platform.OS !== 'web' && (
          <View style={styles.whisperCard}>
            <Ionicons 
              name={whisperReady ? "checkmark-circle" : "alert-circle"} 
              size={20} 
              color={whisperReady ? "#10b981" : "#f59e0b"} 
            />
            <Text style={styles.whisperText}>
              {whisperReady 
                ? "On-device audio transcription ready" 
                : "Audio transcription requires native build"}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* Analyze Button */}
      {selectedFiles.length > 0 && (
        <View style={styles.footer}>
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
                  Analyze {selectedFiles.length} File{selectedFiles.length > 1 ? 's' : ''}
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
    marginBottom: 100,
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
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#0f172a',
    padding: 20,
    paddingBottom: 30,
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
