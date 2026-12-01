import React, {useState} from 'react';
import {Modal, View, Text, TextInput, Button, ScrollView} from 'react-native';
import {setAIConfig} from '../ai-config';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function RootLayout() {
  const [open,setOpen] = useState(true);
  const [base,setBase] = useState('https://api.groq.com/openai/v1');
  const [model,setModel] = useState('');
  const [key,setKey] = useState('');
  const [models,setModels] = useState<string[]>([]);
  const [showModels,setShowModels] = useState(false);
  const [modelError,setModelError] = useState('');
  const [loading,setLoading] = useState(false);
  const loadModels = async () => {
    setLoading(true);setModelError('');setModels([]);
    try {
      const response=await fetch((process.env.EXPO_PUBLIC_BACKEND_URL||'')+'/api/models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ai_base_url:base,ai_api_key:key})});
      if(!response.ok) throw new Error('Catalog unavailable (HTTP '+response.status+')');
      const data=await response.json();setModels(data.models);setShowModels(true);
    } catch(e) {setModelError(e instanceof Error?e.message:'Catalog unavailable');}
    finally {setLoading(false);}
  };
  return (
    <SafeAreaProvider>
      <Modal visible={open} animationType="fade" onRequestClose={()=>{}}>
        <ScrollView contentContainerStyle={{padding:24, gap:12, backgroundColor:'#0f172a', flexGrow:1, justifyContent:'center'}}>
          <Text style={{color:'white',fontSize:24}}>AI Provider Setup</Text>
          <Text style={{color:'white'}}>Choose an endpoint and enter your free-tier model and API key. Credentials are held in memory for this session only.</Text>
          {['https://api.groq.com/openai/v1','https://generativelanguage.googleapis.com/v1beta/openai','https://openrouter.ai/api/v1','https://api.openai.com/v1','https://api.xkiro.com/v1'].map(url=><Button key={url} title={url} disabled={loading} onPress={()=>{setBase(url);setModel('');setModels([]);setShowModels(false);}}/>)}
          <TextInput value={base} editable={!loading} onChangeText={v=>{setBase(v);setModel('');setModels([]);setShowModels(false);}} autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="API base URL"/>
          <TextInput value={model} onChangeText={setModel} autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="Model ID"/>
          <TextInput value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="API key"/>
          <Button title={loading?'Loading models...':'Load available models'} disabled={loading||(!key.trim()&&!base.includes('xkiro.com'))} onPress={loadModels}/>
          {!!modelError && <Text style={{color:'#fca5a5'}}>{modelError}</Text>}
          {showModels && <View style={{maxHeight:220}}><ScrollView nestedScrollEnabled>{models.map(id=><Button key={id} title={id} onPress={()=>{setModel(id);setShowModels(false);}}/>)}</ScrollView></View>}
          <Text style={{color:'white'}}>xKiro and OpenRouter lists are filtered to free models. Other providers may include paid models.</Text>
          <Button title="Continue" disabled={!base.trim()||!model.trim()||!key.trim()} onPress={()=>{setAIConfig({ai_base_url:base.trim(),ai_model:model.trim(),ai_api_key:key.trim()});setOpen(false);}}/>
        </ScrollView>
      </Modal>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#0f172a' },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen 
          name="confirm" 
          options={{ 
            headerShown: false,
            presentation: 'card',
            animation: 'slide_from_bottom'
          }} 
        />
      </Stack>
    </SafeAreaProvider>
  );
}
