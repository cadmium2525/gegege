/*
 * グローバルランキングの Firebase の設定。
 * Firebase コンソール →（歯車）プロジェクトの設定 →「マイアプリ」のウェブアプリにある firebaseConfig から
 * apiKey と projectId の 2 つを写す（この 2 つは公開してよい値。守りは firebase/firestore.rules のルールで行う）。
 * 空のままなら、ランキングの画面は「準備中」になる。手順は README の「グローバルランキング」。
 */
export const FIREBASE = {
  apiKey: 'AIzaSyArbQwFKcNOE38a5l7zj02ZtDZ_Evcm2rg',
  projectId: 'bita-a3cad',
};
