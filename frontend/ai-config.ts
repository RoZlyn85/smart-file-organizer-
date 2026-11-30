export type AIConfig = { ai_base_url: string; ai_model: string; ai_api_key: string };
let config: AIConfig = {ai_base_url:'',ai_model:'',ai_api_key:''};
export const getAIConfig = () => config;
export const setAIConfig = (value: AIConfig) => { config = value; };
