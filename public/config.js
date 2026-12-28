// Paste your Firebase web app settings here to turn on private sign-in and sync.
// These values identify the project; they are not passwords. Leave as null to use the app on one device only.
window.WAYPOST_CONFIG = {
  // Costs also shows amounts in this currency. Each trip can change it.
  home: 'AED',
  firebase: {
    apiKey: 'AIzaSyDJMaPIHOVjjHN4edm06VIvBy0VOGh5Iko',
    authDomain: 'waypost-f1c49.firebaseapp.com',
    projectId: 'waypost-f1c49',
    appId: '1:129552405723:web:c073f22e1f5644c6aca8fe',
  },
  // Optional: the owner's separate Money Tracker app, for “Copy from Money Tracker” in Costs. Remove to hide it.
  // Also public identifiers. Reading anything there needs that app's own login.
  money: {
    firebase: {
      apiKey: 'AIzaSyBVErhcCUE0oDz7M2KTcBSC7BHYvlL21nM',
      authDomain: 'money-tracker-eeeda.firebaseapp.com',
      projectId: 'money-tracker-eeeda',
      appId: '1:339238609529:web:e0e97dea48f9c289acaaa8',
    },
  },
};
