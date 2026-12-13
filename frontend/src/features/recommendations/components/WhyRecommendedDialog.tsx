"use client";

import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { Check, Heart, Lightbulb, MapPin, Sparkles, Star, Users, Wallet } from "lucide-react";
import type { RecommendedHotel } from "@stayreco/shared";
import { formatMoney } from "@/features/stays/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { groupWords, styleAmenities } from "../lib/group-words";

type Reason = { icon: ReactNode; text: ReactNode };

/**
 * The reasons, in the customer's words, that put this hotel on their list: built from the `explanation` the
 * recommender wrote, without its numbers or its vocabulary. A customer reads "Bạn đã ở đây và chấm 4.8★" and "Đúng
 * hồ bơi, spa & massage, đúng điều bạn chọn", the way large sites say "Because you watched…"; the shares and predicted ratings
 * stay on the admin's evaluation page.
 */
function reasonsFor(hotel: RecommendedHotel, t: TFunction, slightlyOverBudget: boolean): Reason[] {
  const e = hotel.explanation;
  if (!e) return [];
  const reasons: Reason[] = [];

  if (e.own !== null) {
    reasons.push({
      icon: <Star className="size-4 fill-amber-400 text-amber-400" aria-hidden />,
      text: t("why.own", { rating: e.own.toFixed(1) }),
    });
  }
  if (e.similar) {
    reasons.push({
      icon: <Heart className="size-4 text-rose-500" aria-hidden />,
      text: (
        <Trans
          ns="recommendations"
          i18nKey="why.similar"
          values={{ name: e.similar.name ?? t("why.somePlace") }}
          components={{ b: <strong /> }}
        />
      ),
    });
  }
  if (e.picked) {
    reasons.push({
      icon: <Heart className="size-4 text-rose-500" aria-hidden />,
      text:
        e.picked.hotelId === hotel.id ? (
          t("why.pickedSame")
        ) : (
          <Trans
            ns="recommendations"
            i18nKey="why.pickedSimilar"
            values={{ name: e.picked.name ?? t("why.somePlace") }}
            components={{ b: <strong /> }}
          />
        ),
    });
  }
  // Mostly carried by guests with the same taste, and nothing of their own to point at.
  if (e.own === null && e.weights.history >= 0.5) {
    reasons.push({
      icon: <Users className="size-4 text-primary" aria-hidden />,
      text: t("why.history"),
    });
  }
  // Guests of the same gender, age group and nationality: their own mean and how many reviews it is from, when the
  // group part carried the hotel, or had some say in its score and the group rated it well. A frequent guest whose
  // group part weighs nothing is not told their group's rating, since it played no part.
  const group = e.groupReview;
  if (group && (e.weights.group >= 0.5 || (e.weights.group > 0 && group.rating >= 4))) {
    reasons.push({
      icon: <Users className="size-4 text-primary" aria-hidden />,
      text: (
        <Trans
          ns="recommendations"
          i18nKey="why.groupReview"
          values={{ group: groupWords(group, t), rating: group.rating.toFixed(1), count: group.reviews }}
          components={{ b: <strong /> }}
        />
      ),
    });
  } else if (e.weights.group >= 0.5) {
    reasons.push({
      icon: <Users className="size-4 text-primary" aria-hidden />,
      text: t("why.group"),
    });
  }
  if (e.styles.length) {
    reasons.push({
      icon: <Check className="size-4 text-emerald-600" aria-hidden />,
      text: t("why.styles", { amenities: styleAmenities(e.styles, t) }),
    });
  }
  if (e.inCity) {
    reasons.push({
      icon: <MapPin className="size-4 text-emerald-600" aria-hidden />,
      text: t("why.inCity", { city: hotel.city }),
    });
  }
  if (e.partyRoom) {
    reasons.push({
      icon: <Users className="size-4 text-emerald-600" aria-hidden />,
      text: t(`why.partyRoom.${e.partyRoom.party}`, { price: formatMoney(e.partyRoom.from) }),
    });
  }
  if (e.hotelRatings === 0) {
    reasons.push({
      icon: <Sparkles className="size-4 text-amber-600" aria-hidden />,
      text: t("why.newHotel"),
    });
  }
  // Outside the cities they picked: said only when their own stay here is not already the reason, and tied to their
  // trips, which are what brought a hotel elsewhere onto the list.
  if (e.inCity === false && e.own === null) {
    reasons.push({
      icon: <MapPin className="size-4 text-muted-foreground" aria-hidden />,
      text: t(e.stays > 0 ? "why.outsideCityTrips" : "why.outsideCity", { city: hotel.city }),
    });
  }
  if (e.overBudget) {
    reasons.push({
      icon: <Wallet className="size-4 text-muted-foreground" aria-hidden />,
      text: t("why.overBudget"),
    });
  } else if (slightlyOverBudget) {
    reasons.push({
      icon: <Wallet className="size-4 text-muted-foreground" aria-hidden />,
      text: t("why.slightlyOverBudget"),
    });
  }
  return reasons;
}

/** "Lý do gợi ý" on a recommended hotel: a short list of plain reasons why it suits this customer. */
export function WhyRecommendedDialog({
  hotel,
  slightlyOverBudget = false,
}: {
  hotel: RecommendedHotel;
  /** Above the customer's own budget, within the recommender's slack (`isSlightlyOverBudget`). */
  slightlyOverBudget?: boolean;
}) {
  const { t } = useTranslation("recommendations");
  const reasons = reasonsFor(hotel, t, slightlyOverBudget);
  if (!reasons.length) return null;

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            size="sm"
            variant="secondary"
            className="h-9 gap-1 rounded-full bg-card/95 px-3 text-xs font-semibold shadow-xs backdrop-blur hover:bg-card"
          />
        }
      >
        <Lightbulb className="size-3.5 text-amber-500" aria-hidden /> {t("why.trigger")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("why.title", { name: hotel.name })}</DialogTitle>
          <DialogDescription>{t("why.description")}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-3 text-sm">
          {reasons.map((reason, index) => (
            <li key={index} className="flex gap-3">
              <span className="mt-0.5 shrink-0">{reason.icon}</span>
              <span className="text-foreground">{reason.text}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
