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
  return (
    <SafeAreaProvider>
      <Modal visible={open} animationType="fade" onRequestClose={()=>{}}>
        <ScrollView contentContainerStyle={{padding:24, gap:12, backgroundColor:'#0f172a', flexGrow:1, justifyContent:'center'}}>
          <Text style={{color:'white',fontSize:24}}>AI Provider Setup</Text>
          <Text style={{color:'white'}}>Choose an endpoint and enter your free-tier model and API key. Credentials are held in memory for this session only.</Text>
          {['https://api.groq.com/openai/v1','https://generativelanguage.googleapis.com/v1beta/openai','https://openrouter.ai/api/v1','https://api.openai.com/v1','https://api.xkiro.com/v1'].map(url=><Button key={url} title={url} onPress={()=>setBase(url)}/>)}
          <TextInput value={base} onChangeText={setBase} autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="API base URL"/>
          <TextInput value={model} onChangeText={setModel} autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="Model ID"/>
          <TextInput value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" style={{backgroundColor:'white',padding:12}} placeholder="API key"/>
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
            presentation: 'modal',
            animation: 'slide_from_bottom'
          }} 
        />
      </Stack>
    </SafeAreaProvider>
  );
}
