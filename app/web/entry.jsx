import React from 'react';
import { AppRegistry } from 'react-native';
import App from '../src/App';

// The same component tree the phone runs, on react-native-web. Nothing in the app is branched for
// this: the browser build is the app, served by the ledger's own server.
AppRegistry.registerComponent('main', () => App);
AppRegistry.runApplication('main', { rootTag: document.getElementById('root') });
