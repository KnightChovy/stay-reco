import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { updateProfileSchema, type CustomerProfile, type Gender } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { formatDate, parseDate } from '@/lib/stay';
import { apiErrorMessage } from '@/services/ApiService';
import { updateProfile } from '@/services/auth.service';
import { useAuthStore } from '@/stores/auth.store';

const genders: { key: Gender; label: string }[] = [
  { key: 'MALE', label: 'Nam' },
  { key: 'FEMALE', label: 'Nữ' },
  { key: 'OTHER', label: 'Khác' },
];

/** Bước đầu của onboarding: số điện thoại và ngày sinh bắt buộc, giới tính và quốc tịch tuỳ chọn (`PATCH /me/profile`). */
export function ProfileStep({ onDone, bottomInset }: { onDone: () => void; bottomInset: number }) {
  const account = useAuthStore((st) => st.account);
  const profile = (account?.profile ?? null) as CustomerProfile | null;
  const [phone, setPhone] = useState(account?.phone ?? '');
  const [birthday, setBirthday] = useState(profile?.dateOfBirth ? formatDate(profile.dateOfBirth) : '');
  const [gender, setGender] = useState<Gender | null>(profile?.gender ?? null);
  const [nationality, setNationality] = useState(profile?.nationality ?? '');
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: updateProfile,
    onSuccess: (updated) => {
      useAuthStore.setState({ account: updated });
      onDone();
    },
    onError: (err) => setError(apiErrorMessage(err, 'Không lưu được hồ sơ. Vui lòng thử lại.')),
  });

  const submit = () => {
    if (save.isPending) return;
    const cleanPhone = phone.replace(/\s/g, '');
    if (!cleanPhone) return setError('Vui lòng nhập số điện thoại.');
    const dateOfBirth = parseDate(birthday);
    if (!dateOfBirth) return setError(dateOfBirth === null ? 'Vui lòng nhập ngày sinh.' : 'Ngày sinh cần theo dạng DD/MM/YYYY.');
    const parsed = updateProfileSchema.safeParse({ phone: cleanPhone, dateOfBirth, gender, nationality: nationality.trim() || null });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      return setError(field === 'phone' ? 'Số điện thoại không hợp lệ.' : field === 'dateOfBirth' ? 'Ngày sinh không hợp lệ.' : 'Vui lòng kiểm tra lại thông tin.');
    }
    setError('');
    save.mutate(parsed.data);
  };

  return (
    <>
      <ScrollView contentContainerClassName="gap-4 p-4 pb-8" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Input label="Số điện thoại *" icon="call" placeholder="0912345678" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} />
        <Input
          label="Ngày sinh *"
          icon="cake"
          placeholder="DD/MM/YYYY"
          keyboardType="numbers-and-punctuation"
          autoComplete="birthdate-full"
          value={birthday}
          onChangeText={setBirthday}
        />
        <View className="gap-1.5">
          <Text variant="label" weight="semibold">
            Giới tính
          </Text>
          <View className="flex-row gap-2">
            {genders.map((g) => {
              const selected = g.key === gender;
              return (
                <Pressable
                  key={g.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setGender(selected ? null : g.key)}
                  className={`min-h-11 flex-1 items-center justify-center rounded-md border ${selected ? 'border-primary bg-primary-fixed' : 'border-surface-container-high'}`}
                >
                  <Text variant="small" weight={selected ? 'semibold' : 'regular'}>
                    {g.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Input label="Quốc tịch" icon="public" placeholder="Việt Nam" value={nationality} onChangeText={setNationality} />
      </ScrollView>

      <View className="gap-2 border-t border-surface-container-high bg-surface-container-lowest p-4" style={{ paddingBottom: Math.max(bottomInset, 12) + 4 }}>
        {!!error && (
          <Text variant="small" color={colors.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
        <Button label={save.isPending ? 'Đang lưu…' : 'Tiếp tục'} icon="arrow_forward" disabled={save.isPending} onPress={submit} />
      </View>
    </>
  );
}
