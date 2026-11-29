import { useRef } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';

type Props = { visible: boolean; onClose: () => void; onScanned: (value: string) => void };

/** Quét QR voucher của khách bằng camera sau (như QrScannerDialog bên web); trả về chuỗi trong mã (qrToken). */
export function QrScanner({ visible, onClose, onScanned }: Props) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {/* Chỉ mount khi mở: mỗi lần mở là một lượt quét mới, camera tắt hẳn khi đóng. */}
      {visible && <Scanner onClose={onClose} onScanned={onScanned} />}
    </Modal>
  );
}

function Scanner({ onClose, onScanned }: Omit<Props, 'visible'>) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  // Camera báo cùng một mã nhiều lần mỗi giây: chỉ nhận lần đầu.
  const scanned = useRef(false);
  const handle = ({ data }: BarcodeScanningResult) => {
    const value = data.trim();
    if (scanned.current || !value) return;
    scanned.current = true;
    onScanned(value);
  };

  return (
    <View className="flex-1 bg-black">
      {!permission ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.white} />
        </View>
      ) : !permission.granted ? (
        <View className="flex-1 items-center justify-center gap-4 px-8">
          <Icon name="no_photography" size={40} color={colors.white} />
          <Text variant="body" color={colors.white} center>
            Cần quyền camera để quét mã QR voucher của khách.
          </Text>
          {permission.canAskAgain ? (
            <Button label="Cho phép dùng camera" leadingIcon="photo_camera" onPress={() => void requestPermission()} />
          ) : (
            // Người dùng đã từ chối hẳn: iOS/Android không hỏi lại, chỉ bật được trong Cài đặt.
            <Button label="Mở Cài đặt" leadingIcon="settings" onPress={() => void Linking.openSettings()} />
          )}
        </View>
      ) : (
        <>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={handle} />
          <View pointerEvents="none" className="flex-1 items-center justify-center gap-5">
            <View className="h-64 w-64 rounded-2xl border-4 border-white/90" />
            <Text variant="label" weight="semibold" color={colors.white} center className="rounded-full bg-black/55 px-4 py-2">
              Đưa mã QR voucher của khách vào khung
            </Text>
          </View>
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Đóng camera"
        onPress={onClose}
        hitSlop={8}
        className="absolute right-4 h-11 w-11 items-center justify-center rounded-full bg-black/55"
        style={{ top: insets.top + 8 }}
      >
        <Icon name="close" color={colors.white} />
      </Pressable>
    </View>
  );
}
