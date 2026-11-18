import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const configured = process.env.EXPO_PUBLIC_API_URL;
const base = (configured || (Platform.OS === 'android' ? 'http://10.0.2.2:3001/api/v1' : 'http://127.0.0.1:3001/api/v1')).replace(/\/$/, '');
const key = 'capitular_session';
let token: string | null = null;
export type Actor = { id:string; profiles:string[]; memberId:string|null };
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
  if (!__DEV__ && !base.startsWith('https://')) throw new Error('Configure a API HTTPS para produção.');
  const response=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new ApiError(result.message??'Não foi possível concluir a operação.',response.status);
  return result as T;
}
export async function restore(){
  const saved=await SecureStore.getItemAsync(key);
  if(saved){try{const session=JSON.parse(saved);if(session.base===base)token=session.token;}catch{}}
  if(!token)return null;
  try{return await api<Actor>('/auth/me');}catch(e){if(e instanceof ApiError&&e.status===401){await clearSession();return null;}throw e;}
}
export async function clearSession(){token=null;await SecureStore.deleteItemAsync(key);}
export async function login(email:string,password:string){
  const result=await api<{token:string}>('/auth/login','POST',{email,password,client:'mobile'});
  token=result.token;
  await SecureStore.setItemAsync(key,JSON.stringify({base,token}));
  return api<Actor>('/auth/me');
}
export async function logout(){try{await api('/auth/logout','POST');}catch(e){if(!(e instanceof ApiError&&e.status===401))throw e;}finally{await clearSession();}}
