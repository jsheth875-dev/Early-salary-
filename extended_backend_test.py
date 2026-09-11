#!/usr/bin/env python3
"""
Extended Backend API Tests - Testing edge cases and validation scenarios
"""

import requests
import json
import os
from datetime import datetime, timedelta

# Backend URL from frontend environment configuration
BASE_URL = "https://hr-dashboard-156.preview.emergentagent.com/api"
TEST_EMPLOYEE_ID = os.environ.get("TEST_EMPLOYEE_ID", "test_employee_id")

class ExtendedTester:
    def __init__(self):
        self.session = requests.Session()
    
    def make_request(self, method, endpoint, **kwargs):
        """Make HTTP request with error handling"""
        url = f"{BASE_URL}{endpoint}"
        try:
            response = self.session.request(method, url, timeout=30, **kwargs)
            return response
        except requests.exceptions.RequestException as e:
            print(f"❌ Connection error: {str(e)}")
            return None
    
    def test_fee_calculation_edge_cases(self):
        """Test specific fee calculation scenarios"""
        print("🧪 Testing Fee Calculation Edge Cases...")
        
        # First, clear any existing requests by creating a new employee
        new_employee_data = {
            "id": "emp_test_002",
            "name": "Test Employee",
            "email": "test@company.com", 
            "monthly_salary": 100000,  # Higher salary for testing
            "joining_date": "2022-01-15",  # > 1 year ago
            "bank_account": "9876543210",
            "bank_name": "SBI",
            "ifsc_code": "SBIN0001234"
        }
        
        # Create test employee directly in database (simulate)
        # For now, test with the configured employee and handle monthly limit
        
        print("Testing various amount scenarios...")
        
        test_cases = [
            # (amount, expected_fee, test_description)
            (1000, 499, "Minimum amount"),
            (25000, 499, "Exactly at 25k boundary"),
            (25001, 999, "Just above 25k boundary"),
            (50000, 999, "50k amount"),
            (100000, 999, "Exactly at 100k boundary"),
        ]
        
        for amount, expected_fee, description in test_cases:
            print(f"  Testing {description}: ₹{amount}")
            
            # Check what the eligibility endpoint says
            response = self.make_request('GET', f'/early-salary/eligibility/{TEST_EMPLOYEE_ID}')
            if response and response.status_code == 200:
                eligibility = response.json()
                print(f"    Eligibility: {eligibility.get('eligible')}, Max: ₹{eligibility.get('max_advance_amount', 'N/A')}")
                
                if eligibility.get('eligible'):
                    # Try the request
                    request_data = {
                        "employee_id": TEST_EMPLOYEE_ID,
                        "advance_amount": amount
                    }
                    
                    response = self.make_request('POST', '/early-salary/request', json=request_data)
                    if response:
                        if response.status_code == 200:
                            data = response.json()
                            actual_fee = data.get('platform_fee')
                            if actual_fee == expected_fee:
                                print(f"    ✅ Correct fee: ₹{actual_fee}")
                            else:
                                print(f"    ❌ Wrong fee: ₹{actual_fee}, expected ₹{expected_fee}")
                        else:
                            print(f"    ❌ Request failed: {response.status_code} - {response.text}")
                    break  # Only test one successful request due to monthly limit
                else:
                    print(f"    ⏭️ Skipping due to monthly limit")
                    break
    
    def test_validation_scenarios(self):
        """Test various validation scenarios"""
        print("\n🧪 Testing Validation Scenarios...")
        
        test_cases = [
            # (amount, should_fail, expected_error_keyword)
            (500, True, "Minimum"),
            (999, True, "Minimum"), 
            (1000, False, None),  # Should succeed if eligible
            (40001, True, "exceeds"),  # Above the default max for the configured employee
            (100001, True, "exceeds"),  # Above absolute limit
        ]
        
        for amount, should_fail, error_keyword in test_cases:
            print(f"  Testing amount ₹{amount}...")
            
            request_data = {
                "employee_id": TEST_EMPLOYEE_ID, 
                "advance_amount": amount
            }
            
            response = self.make_request('POST', '/early-salary/request', json=request_data)
            
            if response is None:
                print(f"    ❌ Connection failed")
                continue
                
            if should_fail:
                if response.status_code == 400:
                    error_text = response.text
                    if error_keyword and error_keyword.lower() in error_text.lower():
                        print(f"    ✅ Correctly rejected: {error_text}")
                    else:
                        print(f"    ⚠️ Rejected but wrong reason: {error_text}")
                else:
                    print(f"    ❌ Should have failed but got status {response.status_code}")
            else:
                if response.status_code == 200:
                    print(f"    ✅ Correctly accepted")
                elif response.status_code == 400 and "Already requested" in response.text:
                    print(f"    ✅ Monthly limit reached (expected)")
                else:
                    print(f"    ❌ Should have succeeded but got: {response.status_code} - {response.text}")
    
    def test_employee_tenure_scenarios(self):
        """Test employee tenure validation"""
        print("\n🧪 Testing Employee Tenure Scenarios...")
        
        # Test with the configured employee
        response = self.make_request('GET', f'/early-salary/eligibility/{TEST_EMPLOYEE_ID}')
        
        if response and response.status_code == 200:
            eligibility = response.json()
            tenure_years = eligibility.get('tenure_years', 0)
            
            print(f"  Employee {TEST_EMPLOYEE_ID} tenure: {tenure_years} years")
            
            if tenure_years >= 1:
                if eligibility.get('eligible') or "Already requested" in eligibility.get('reason', ''):
                    print(f"    ✅ Tenure check passed")
                else:
                    print(f"    ❌ Should be eligible with > 1 year tenure: {eligibility}")
            else:
                print(f"    ❌ Demo employee should have > 1 year tenure")
        
        # Test non-existent employee
        response = self.make_request('GET', '/early-salary/eligibility/emp_999')
        if response:
            if response.status_code == 404:
                print(f"    ✅ Non-existent employee correctly returns 404")
            else:
                print(f"    ❌ Non-existent employee should return 404, got {response.status_code}")
    
    def test_data_integrity(self):
        """Test data integrity and consistency"""
        print("\n🧪 Testing Data Integrity...")
        
        # Get employee data
        emp_response = self.make_request('GET', f'/employee/{TEST_EMPLOYEE_ID}')
        if emp_response and emp_response.status_code == 200:
            employee = emp_response.json()
            
            # Get eligibility
            elig_response = self.make_request('GET', f'/early-salary/eligibility/{TEST_EMPLOYEE_ID}')
            if elig_response and elig_response.status_code == 200:
                eligibility = elig_response.json()
                
                # Check if max_advance_amount is 50% of salary
                if eligibility.get('eligible'):
                    expected_max = employee['monthly_salary'] * 0.5
                    actual_max = eligibility.get('max_advance_amount')
                    
                    if actual_max == expected_max:
                        print(f"    ✅ Max advance calculation correct: ₹{actual_max} (50% of ₹{employee['monthly_salary']})")
                    else:
                        print(f"    ❌ Max advance wrong: ₹{actual_max}, expected ₹{expected_max}")
        
        # Test voucher data consistency
        vouchers_response = self.make_request('GET', f'/vouchers/{TEST_EMPLOYEE_ID}')
        if vouchers_response and vouchers_response.status_code == 200:
            vouchers = vouchers_response.json()
            
            # Check each voucher individually
            for voucher in vouchers[:1]:  # Test first voucher
                individual_response = self.make_request('GET', f"/voucher/{voucher['id']}")
                if individual_response and individual_response.status_code == 200:
                    individual_voucher = individual_response.json()
                    
                    if voucher['name'] == individual_voucher['name']:
                        print(f"    ✅ Voucher data consistency: {voucher['name']}")
                    else:
                        print(f"    ❌ Voucher data inconsistent: {voucher['name']} vs {individual_voucher['name']}")
                break
    
    def run_extended_tests(self):
        """Run all extended tests"""
        print("🧪 Running Extended Backend API Tests")
        print("=" * 60)
        
        self.test_fee_calculation_edge_cases()
        self.test_validation_scenarios()
        self.test_employee_tenure_scenarios()
        self.test_data_integrity()
        
        print("\n" + "=" * 60)
        print("✅ Extended testing completed")

if __name__ == "__main__":
    tester = ExtendedTester()
    tester.run_extended_tests()
