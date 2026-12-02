import { useCurrency } from './use-currency';
import './currency-toggle.css';

/**
 * 통화 전환 토글. 화면 오른쪽 위에 고정된다.
 *
 * 두 통화를 **한 줄에 모두 보여주고 선택된 쪽을 강조**하는 이유: 버튼 하나에 현재 통화만
 * 쓰면 그것이 "지금 보는 통화"인지 "누르면 바뀔 통화"인지 알 수 없다. 실제로 가장 흔한
 * 혼동이라 둘 다 보여준다.
 *
 * 환율을 못 받았을 때 원화 쪽을 비활성화하는 이유: 눌러봐야 모든 금액이 `—`가 된다.
 * 누르기 전에 왜 안 되는지 알려주는 편이 낫다.
 * @returns 통화 토글 엘리먼트
 */
export function CurrencyToggle() {
  const { currency, rateKrwPerUsd, rateSource, appliedMonth, isMonthlyRate, toggleCurrency } =
    useCurrency();
  const canShowKrw = rateKrwPerUsd !== null;

  return (
    <div className="currency-toggle no-print">
      <div
        className="currency-toggle__group"
        role="group"
        aria-label="표시 통화"
        title={
          canShowKrw
            ? `환율 ${rateKrwPerUsd.toLocaleString('ko-KR')}원/$ · ${rateSource}`
            : '환율을 불러오지 못해 원화로 표시할 수 없습니다.'
        }
      >
        <button
          type="button"
          className={
            currency === 'USD' ? 'currency-toggle__option is-active' : 'currency-toggle__option'
          }
          aria-pressed={currency === 'USD'}
          onClick={() => {
            if (currency !== 'USD') toggleCurrency();
          }}
        >
          USD
        </button>
        <button
          type="button"
          className={
            currency === 'KRW' ? 'currency-toggle__option is-active' : 'currency-toggle__option'
          }
          aria-pressed={currency === 'KRW'}
          disabled={!canShowKrw}
          onClick={() => {
            if (currency !== 'KRW') toggleCurrency();
          }}
        >
          KRW
        </button>
      </div>

      {/*
        환율 근거를 숨기지 않는다. 환산값을 믿어도 되는지 판단할 재료다.
        월별 수집분이 아니면 그 사실을 함께 밝힌다 — 모든 달을 같은 환율로 환산 중이라는 뜻이다.
      */}
      <span className="currency-toggle__rate">
        {canShowKrw
          ? `₩${rateKrwPerUsd.toLocaleString('ko-KR')} / $1${
              isMonthlyRate ? ` · ${appliedMonth}` : ' · 수기'
            }`
          : '환율 없음'}
      </span>
    </div>
  );
}
