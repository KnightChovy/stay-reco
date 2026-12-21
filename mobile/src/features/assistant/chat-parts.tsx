import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import type { AssistantHotel, AssistantMessage, BookingProposal, CancellationProposal } from '@stayreco/shared';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/constants/theme';
import { images } from '@/lib/mock-data';
import { defaultStay, formatDate, formatVnd, type Stay } from '@/lib/stay';
import { HomeSearch } from '@/features/stays/HomeSearch';
import { getBooking } from '@/services/bookings.service';

/** Ngày lưu trú cuộc trò chuyện đã chốt (từ đề xuất gần nhất), để mở khách sạn đúng ngày. */
export type StayDates = { checkIn: string; checkOut: string; guests: number; rooms: number } | null;

const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** `**đậm**` trong một dòng. */
function Inline({ text, color }: { text: string; color?: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text variant="body" color={color}>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? (
          <Text key={i} variant="body" weight="bold" color={color}>
            {p.slice(2, -2)}
          </Text>
        ) : (
          p
        ),
      )}
    </Text>
  );
}

/** Markdown nhẹ của trợ lý: đoạn văn, gạch đầu dòng (`-`, `*`, `•`, `1.`) và chữ đậm; không HTML. */
export function ChatMarkdown({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <View className="gap-1.5">
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return null;
        const bullet = /^([-*•]|\d+\.)\s+(.*)$/.exec(line);
        if (bullet) {
          return (
            <View key={i} className="flex-row gap-2 pl-1">
              <Text variant="body">{/^\d/.test(bullet[1]) ? bullet[1] : '•'}</Text>
              <View className="flex-1">
                <Inline text={bullet[2]} />
              </View>
            </View>
          );
        }
        return <Inline key={i} text={line.replace(/^#+\s*/, '')} />;
      })}
    </View>
  );
}

function HotelCards({ hotels, dates }: { hotels: AssistantHotel[]; dates: StayDates }) {
  if (hotels.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2.5 pr-4">
      {hotels.map((hotel) => (
        <Pressable
          key={hotel.id}
          accessibilityRole="link"
          accessibilityLabel={`Xem ${hotel.name}`}
          onPress={() =>
            router.push({ pathname: '/hotels/[id]', params: { id: hotel.id, destination: hotel.city, ...(dates ?? {}) } })
          }
          className="w-56 overflow-hidden rounded-lg bg-surface-container-lowest shadow-card"
        >
          <View className="h-28 bg-surface-container">
            <Image source={hotel.coverImageUrl ?? images.anNhien} className="absolute inset-0" contentFit="cover" />
            {hotel.rating !== null && (
              <View className="absolute left-2 top-2 flex-row items-center gap-1 rounded-full bg-white/[0.92] px-2 py-0.5">
                <Icon name="star" size={12} color="#f5c04a" />
                <Text variant="caption" weight="bold">
                  {hotel.rating.toFixed(1)}
                </Text>
              </View>
            )}
          </View>
          <View className="gap-1 p-3">
            <Text variant="label" weight="semibold" numberOfLines={2}>
              {hotel.name}
            </Text>
            <Text variant="caption" color={colors.onSurfaceVariant}>
              {hotel.city}
              {hotel.starRating ? ` · ${hotel.starRating} sao` : ''}
            </Text>
            {!!hotel.reason && (
              <Text variant="caption" color={colors.secondary} numberOfLines={2}>
                {hotel.reason}
              </Text>
            )}
            <Text variant="label" weight="bold" color={colors.primary}>
              {hotel.fromTotal !== null
                ? `${formatVnd(hotel.fromTotal)} · ${hotel.nights} đêm`
                : hotel.pricePerNightFrom !== null
                  ? `Từ ${formatVnd(hotel.pricePerNightFrom)} / đêm`
                  : 'Xem giá theo ngày'}
            </Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Thanh toán ngay trong khung chat (như ChatPayment bên web): QR chuyển khoản khi đơn còn chờ, rồi "Đã thanh toán". */
function ChatPayment({ bookingId }: { bookingId: string }) {
  const { data: b } = useQuery({
    queryKey: ['bookings', bookingId],
    queryFn: () => getBooking(bookingId),
    // SePay báo đã nhận tiền qua webhook: đọc lại vài giây một lần khi đơn còn chờ.
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 4000 : false),
  });
  if (!b) return <ActivityIndicator color={colors.primary} />;
  const open = () => router.push({ pathname: b.status === 'PENDING' ? '/booking/payment' : '/booking/detail', params: { id: b.id } });
  if (b.status !== 'PENDING' || !b.payment)
    return (
      <>
        <Text variant="caption" weight="semibold" color={b.paidAt ? colors.tertiaryContainer : colors.onSurfaceVariant}>
          {b.paidAt ? `Đã thanh toán · mã đặt phòng ${b.code}` : b.status === 'EXPIRED' ? 'Hết thời gian giữ phòng, chưa thanh toán.' : `Đơn ${b.code}`}
        </Text>
        <Button label="Xem đơn đặt phòng" variant="secondary" onPress={open} />
      </>
    );
  const p = b.payment;
  return (
    <View className="gap-2 border-t border-surface-container-high pt-2.5">
      <Text variant="caption" weight="bold" color={colors.primary}>
        QUÉT MÃ ĐỂ CHUYỂN KHOẢN · giữ phòng đến {time(p.expiresAt)}
      </Text>
      <Image source={p.qrImageUrl} className="h-52 w-52 self-center rounded-md" contentFit="contain" accessibilityLabel={`Mã VietQR chuyển ${formatVnd(p.amount)}`} />
      <Text variant="caption" color={colors.onSurfaceVariant}>
        {p.bankName} · {p.accountNumber} · {p.accountName}
      </Text>
      <Text variant="caption">
        Số tiền <Text variant="caption" weight="bold">{formatVnd(p.amount)}</Text>, nội dung <Text variant="caption" weight="bold">{p.transferContent}</Text>
      </Text>
      <Button label="Trả bằng ví hoặc xem chi tiết" variant="secondary" onPress={open} />
    </View>
  );
}

/** Đơn trợ lý đã tính giá. Trợ lý không tự đặt: khách bấm "Xác nhận đặt phòng" một lần, trong 30 phút. */
function ProposalCard({ proposal, now, pending, onConfirm }: { proposal: BookingProposal; now: number; pending: boolean; onConfirm: () => void }) {
  const booked = proposal.bookingId !== null;
  const expired = !booked && Date.parse(proposal.expiresAt) <= now;
  return (
    <View className="overflow-hidden rounded-lg border border-primary-fixed bg-surface-container-lowest">
      <View className="flex-row items-center justify-between gap-2 bg-surface-container-low px-3.5 py-2.5">
        <Text variant="caption" weight="bold" color={colors.primary}>
          ĐỀ XUẤT ĐẶT PHÒNG
        </Text>
        <Text variant="caption" weight="semibold" color={booked ? colors.secondary : colors.onSurfaceVariant}>
          {booked ? 'Đã đặt' : expired ? 'Đã hết hạn' : `Giữ giá đến ${time(proposal.expiresAt)}`}
        </Text>
      </View>
      <View className="gap-2 p-3.5">
        <View>
          <Text variant="label" weight="semibold">
            {proposal.hotelName}
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {proposal.roomTypeName} × {proposal.rooms}
          </Text>
        </View>
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {formatDate(proposal.checkIn)} → {formatDate(proposal.checkOut)} · {proposal.guests} khách · {proposal.guestName}
        </Text>
        <Text variant="caption" color={colors.secondary}>
          {proposal.freeCancellationUntil
            ? `Huỷ miễn phí đến ${new Date(proposal.freeCancellationUntil).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}`
            : 'Không huỷ miễn phí'}
        </Text>
        <View className="flex-row items-baseline justify-between border-t border-surface-container-high pt-2">
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Tổng tiền
          </Text>
          <Text variant="h3" weight="bold" color={colors.primary}>
            {formatVnd(proposal.total)}
          </Text>
        </View>
        {booked ? (
          <ChatPayment bookingId={proposal.bookingId!} />
        ) : expired ? (
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Đề xuất chỉ giữ giá 30 phút. Nhắn trợ lý “báo giá lại” để có đề xuất mới.
          </Text>
        ) : (
          <>
            <Button label={pending ? 'Đang đặt…' : 'Xác nhận đặt phòng'} disabled={pending} onPress={onConfirm} />
            <Text variant="caption" color={colors.onSurfaceVariant} center>
              Mã QR chuyển khoản hiện ngay tại đây, phòng được giữ 15 phút.
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

/** Đề xuất huỷ đơn: trợ lý chỉ tính phí và tiền hoàn; khách tự bấm "Xác nhận huỷ" trong 30 phút. */
function CancellationCard({ proposal, now, pending, onConfirm }: { proposal: CancellationProposal; now: number; pending: boolean; onConfirm: () => void }) {
  const done = proposal.outcome !== null;
  const expired = !done && Date.parse(proposal.expiresAt) <= now;
  const row = (label: string, value: string, strong?: boolean) => (
    <View className="flex-row items-baseline justify-between gap-2">
      <Text variant="caption" weight={strong ? 'bold' : 'regular'} color={strong ? colors.onSurface : colors.onSurfaceVariant}>
        {label}
      </Text>
      <Text variant={strong ? 'h3' : 'caption'} weight={strong ? 'bold' : 'regular'} color={strong ? colors.primary : colors.onSurfaceVariant}>
        {value}
      </Text>
    </View>
  );
  return (
    <View className="overflow-hidden rounded-lg border border-error-container bg-surface-container-lowest">
      <View className="flex-row items-center justify-between gap-2 bg-error-container px-3.5 py-2.5">
        <Text variant="caption" weight="bold" color={colors.error}>
          ĐỀ XUẤT HUỶ PHÒNG
        </Text>
        {(done || expired) && (
          <Text variant="caption" weight="semibold" color={colors.onSurfaceVariant} className="flex-1 text-right">
            {done ? (proposal.outcome === 'REFUND_PENDING' ? 'Chờ khách sạn duyệt hoàn tiền' : 'Đã huỷ') : 'Đã hết hạn'}
          </Text>
        )}
      </View>
      <View className="gap-2 p-3.5">
        <View>
          <Text variant="label" weight="semibold">
            {proposal.hotelName}
          </Text>
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {formatDate(proposal.checkIn)} → {formatDate(proposal.checkOut)} · {proposal.bookingCode}
          </Text>
        </View>
        <View className="gap-1 border-t border-surface-container-high pt-2">
          {row('Đã thanh toán', formatVnd(proposal.paid))}
          {row('Phí huỷ', proposal.fee > 0 ? `−${formatVnd(proposal.fee)}` : 'Miễn phí')}
          {row('Được hoàn về ví', formatVnd(proposal.refund), true)}
        </View>
        <Text variant="caption" color={colors.onSurfaceVariant} className="rounded-md bg-surface-container-low p-2.5">
          {proposal.refund > 0
            ? proposal.needsApproval
              ? 'Tiền hoàn về ví StayReco sau khi khách sạn duyệt yêu cầu. Phòng vẫn giữ cho bạn tới lúc đó.'
              : 'Tiền hoàn về ví StayReco ngay khi huỷ.'
            : 'Theo chính sách huỷ, đơn này không được hoàn tiền.'}
          {proposal.freeUntil ? ` Huỷ miễn phí đến ${new Date(proposal.freeUntil).toLocaleString('vi-VN')}.` : ''}
        </Text>
        {done ? (
          <Button label="Xem đơn đặt phòng" variant="secondary" onPress={() => router.push({ pathname: '/booking/detail', params: { id: proposal.bookingId } })} />
        ) : expired ? (
          <Text variant="caption" color={colors.onSurfaceVariant}>
            Đề xuất chỉ có hiệu lực 30 phút. Nhắn trợ lý “huỷ lại đơn {proposal.bookingCode}” để tính lại.
          </Text>
        ) : (
          <Button label={pending ? 'Đang huỷ…' : 'Xác nhận huỷ'} leadingIcon="cancel" disabled={pending} onPress={onConfirm} style={{ backgroundColor: colors.error }} />
        )}
      </View>
    </View>
  );
}

export function AssistantAvatar({ size = 32 }: { size?: number }) {
  return (
    <View className="items-center justify-center rounded-full bg-primary-container" style={{ width: size, height: size }}>
      <Icon name="auto_awesome" size={size / 2} color={colors.white} />
    </View>
  );
}

/** Nhân viên khách sạn trong khung chat: tai nghe, màu xanh lá, cạnh robot của trợ lý. */
export function StaffAvatar({ size = 32 }: { size?: number }) {
  return (
    <View className="items-center justify-center rounded-full bg-tertiary-fixed" style={{ width: size, height: size }}>
      <Icon name="support_agent" size={size / 2} color={colors.tertiary} />
    </View>
  );
}

export function UserBubble({ text, note }: { text: string; note?: string }) {
  return (
    <View className="items-end gap-1">
      <View className="max-w-[85%] rounded-xl rounded-br-sm bg-primary p-3.5">
        <Text variant="body" color={colors.white}>
          {text}
        </Text>
      </View>
      {!!note && (
        <Text variant="caption" color={colors.onSurfaceVariant}>
          {note}
        </Text>
      )}
    </View>
  );
}

export function MessageRow({
  message,
  dates,
  now,
  confirmingId,
  onConfirm,
  cancellingId,
  onConfirmCancel,
  onReply,
  onRate,
}: {
  message: AssistantMessage;
  dates: StayDates;
  now: number;
  confirmingId: string | null;
  onConfirm: (proposalId: string) => void;
  cancellingId: string | null;
  onConfirmCancel: (proposalId: string) => void;
  /** Chỉ truyền cho câu trả lời mới nhất khi không đang gửi: chip gợi ý của nó còn bấm được, như bên web. */
  onReply?: (text: string) => void;
  /** 👍/👎; null bỏ chọn. */
  onRate?: (value: 'UP' | 'DOWN' | null) => void;
}) {
  if (message.role === 'SYSTEM') {
    return (
      <Text variant="caption" color={colors.onSurfaceVariant} center className="mx-6 rounded-full bg-surface-container-low px-3 py-1.5">
        {message.content}
      </Text>
    );
  }
  if (message.role === 'USER') return <UserBubble text={message.content} note={time(message.createdAt)} />;
  if (message.role === 'STAFF') {
    return (
      <View className="flex-row gap-2.5">
        <StaffAvatar />
        <View className="flex-1 gap-1">
          <Text variant="caption" weight="semibold" color={colors.tertiary}>
            {message.author ?? 'Nhân viên khách sạn'}
            <Text variant="caption" color={colors.onSurfaceVariant}>
              {' '}
              · Nhân viên khách sạn · {time(message.createdAt)}
            </Text>
          </Text>
          <View className="self-start rounded-xl rounded-tl-sm border border-tertiary-fixed bg-surface-container-lowest p-3.5">
            <Text variant="body">{message.content}</Text>
          </View>
        </View>
      </View>
    );
  }
  return (
    <View className="flex-row gap-2.5">
      <AssistantAvatar />
      <View className="flex-1 gap-2.5">
        {!!message.content && (
          <View className="self-start rounded-xl rounded-tl-sm bg-surface-container-lowest p-3.5 shadow-card">
            <ChatMarkdown content={message.content} />
          </View>
        )}
        <HotelCards hotels={message.hotels} dates={dates} />
        {message.proposal && (
          <ProposalCard
            proposal={message.proposal}
            now={now}
            pending={confirmingId === message.proposal.id}
            onConfirm={() => onConfirm(message.proposal!.id)}
          />
        )}
        {message.cancellation && (
          <CancellationCard
            proposal={message.cancellation}
            now={now}
            pending={cancellingId === message.cancellation.id}
            onConfirm={() => onConfirmCancel(message.cancellation!.id)}
          />
        )}
        {onReply && message.askTrip && <TripPicker ask={message.askTrip} onSend={onReply} />}
        {onReply && message.suggestions.length > 0 && (
          <View className="flex-row flex-wrap gap-2" accessibilityLabel="Gợi ý trả lời">
            {message.suggestions.map((text) => (
              <Pressable
                key={text}
                accessibilityRole="button"
                onPress={() => onReply(text)}
                className="min-h-10 justify-center rounded-full border border-primary/30 bg-surface-container-lowest px-3.5 py-2"
              >
                <Text variant="small" weight="medium" color={colors.primary}>
                  {text}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        <View className="flex-row items-center gap-3">
          <Text variant="caption" color={colors.onSurfaceVariant} className="flex-1">
            Trợ lý StayReco · {time(message.createdAt)}
          </Text>
          {onRate &&
            (['UP', 'DOWN'] as const).map((v) => {
              const on = message.feedback === v;
              return (
                <Pressable
                  key={v}
                  accessibilityRole="button"
                  accessibilityLabel={v === 'UP' ? 'Câu trả lời hữu ích' : 'Câu trả lời chưa tốt'}
                  accessibilityState={{ selected: on }}
                  hitSlop={8}
                  onPress={() => onRate(on ? null : v)}
                >
                  <Icon name={v === 'UP' ? 'thumb_up' : 'thumb_down'} size={16} color={on ? colors.primary : colors.outline} />
                </Pressable>
              );
            })}
        </View>
      </View>
    </View>
  );
}

/** Trợ lý hỏi điểm đến, ngày, số khách: khách chọn bằng khung tìm kiếm, gửi lại thành một câu (như TripPicker của web). */
function TripPicker({ ask, onSend }: { ask: NonNullable<AssistantMessage['askTrip']>; onSend: (text: string) => void }) {
  const [stay, setStay] = useState<Stay>(() => {
    const d = defaultStay();
    const valid = !!ask.checkIn && !!ask.checkOut && ask.checkOut > ask.checkIn;
    return {
      ...d,
      destination: ask.destination ?? '',
      ...(valid ? { checkIn: ask.checkIn!, checkOut: ask.checkOut! } : {}),
      guests: ask.guests ?? d.guests,
    };
  });
  return (
    <View className="rounded-lg bg-surface-container-lowest p-3 shadow-card">
      <HomeSearch
        stay={stay}
        onChange={setStay}
        suggestHotels={false}
        submitLabel="Gửi cho trợ lý"
        onSearch={() =>
          onSend(
            `Mình muốn ở ${stay.destination.trim()} từ ${formatDate(stay.checkIn)} đến ${formatDate(stay.checkOut)}, ${stay.guests} khách, ${stay.rooms} phòng.`,
          )
        }
      />
    </View>
  );
}

/** Câu trả lời đang được viết: chữ tới đâu hiện tới đó; chưa có chữ thì hiện trợ lý đang làm gì. */
export function TypingBubble({ status, text }: { status?: string; text?: string }) {
  // Dòng gợi ý nhanh (">> …") và ghi chú nội bộ ("[…]") server bỏ khỏi câu đã lưu; khi đang viết thì ẩn luôn.
  const visible = (text ?? '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('>>') && !(l.trim().startsWith('[') && l.trim().endsWith(']')))
    .join('\n')
    .trim();
  return (
    <View className="flex-row items-start gap-2.5" accessibilityLiveRegion="polite">
      <AssistantAvatar />
      {visible ? (
        <View className="flex-1 self-start rounded-xl rounded-tl-sm bg-surface-container-lowest p-3.5 shadow-card">
          <ChatMarkdown content={visible} />
        </View>
      ) : (
        <View className="flex-row items-center gap-2 rounded-xl rounded-tl-sm bg-surface-container-lowest px-3.5 py-3 shadow-card">
          <ActivityIndicator size="small" color={colors.primary} />
          <Text variant="caption" color={colors.onSurfaceVariant}>
            {status || 'Trợ lý đang tìm phòng và tính giá…'}
          </Text>
        </View>
      )}
    </View>
  );
}
