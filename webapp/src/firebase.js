import { initializeApp }           from 'firebase/app';
import {
  getDatabase,
  ref,
  onValue,
  query,
  orderByChild,
  limitToLast,
  get,
  set,
} from 'firebase/database';

// REPLACE with your Firebase project configuration
const firebaseConfig = {
  apiKey: "AIzaSyCSckpK9iKUKH-qiG10GXm7tie30vnK7MA",
  authDomain: "smart-energy-monitoring-5d3f5.firebaseapp.com",
  databaseURL: "https://smart-energy-monitoring-5d3f5-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "smart-energy-monitoring-5d3f5",
  storageBucket: "smart-energy-monitoring-5d3f5.firebasestorage.app",
  messagingSenderId: "995795337251",
  appId: "1:995795337251:web:5aec24fdb9e7a0990b3196",
  measurementId: "G-X4VXPD98LT"
};

const app = initializeApp(firebaseConfig);
const db  = getDatabase(app);
 
export {
  db,
  ref,
  onValue,
  query,
  orderByChild,
  limitToLast,
  get,
  set,
};
