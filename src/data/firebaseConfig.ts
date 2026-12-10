// Firebase 연결 설정값(firebaseConfig).
// 이 값은 비밀번호가 아니라 "어느 Firebase 프로젝트에 연결할지"를 알려 주는 공개 주소입니다.
// 실제 데이터 보호는 firestore.rules(보안 규칙)가 맡습니다.
// 값이 비어 있으면(null) 앱은 브라우저 저장소(시험판)로 동작합니다.
import type { FirebaseOptions } from 'firebase/app';

export const firebaseConfig: FirebaseOptions | null = {
  apiKey: 'AIzaSyCVHk-iZ4s8_bmr6LM0mqMo3bBW5OJQ4UE',
  authDomain: 'classmoney-ca90e.firebaseapp.com',
  projectId: 'classmoney-ca90e',
  storageBucket: 'classmoney-ca90e.firebasestorage.app',
  messagingSenderId: '252830529666',
  appId: '1:252830529666:web:aba34e69baba6ab5d09c9b',
};
