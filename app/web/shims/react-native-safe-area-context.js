import React from 'react';
import { View } from 'react-native';
// A browser has no notch to keep clear of. The provider still has to be a flex container: the app's
// shell fills the window and the tab bar sits at the bottom of it, exactly as on the phone.
export const SafeAreaProvider = ({ children, style }) => <View style={[{ flex: 1 }, style]}>{children}</View>;
export const SafeAreaView = ({ children, style, edges, ...rest }) => <View style={style} {...rest}>{children}</View>;
export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
