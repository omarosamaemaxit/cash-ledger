import { registerRootComponent } from 'expo';
import App from './src/App';
import { registerTodayWidget } from './src/widget-task';

registerRootComponent(App);
// Android starts the JS runtime for the home-screen widget on its own, before any screen
// exists, so the widget's handler is registered at the same level as the app itself.
registerTodayWidget();
